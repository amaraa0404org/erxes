import type { JobWithMetadata, PgBoss } from 'pg-boss';
import { describeError, isLastAttempt, type JobOutcome, orgOf, spare } from '~/modules/jobs/queues';
import type { Calls } from '../calls';
import type { DoorbellEnv } from './bindings';
import { log } from './log';

interface Dispatch {
  bound: Pick<DoorbellEnv, 'JOBS' | 'FAILURES'>;
  boss: PgBoss;
  calls: Calls;
}

/** Whether core's Worker said how the job ended: whatever else came back is no outcome. */
const isOutcomeOf = (id: string, answer: JobOutcome | undefined | null): answer is JobOutcome =>
  answer?.id === id && (answer.status === 'completed' || answer.status === 'failed');

/** What `answer` answers, unless pg-boss ends the attempt first. */
const inTime = async <T>(answer: Promise<T>, signal: AbortSignal) => {
  const { promise, reject } = Promise.withResolvers<never>();
  const end = () => reject(new Error('the attempt was over before its Worker answered'));

  signal.addEventListener('abort', end, { once: true });

  try {
    return await Promise.race([answer, promise]);
  } finally {
    signal.removeEventListener('abort', end);
  }
};

/** What the log says of an attempt that ended badly. */
const factsOf = (queue: string, job: JobWithMetadata<unknown>, err: unknown) => ({
  queue,
  job: job.id,
  attempt: job.retryCount + 1,
  err,
});

/**
 * pg-boss ended the attempt, as its time was over or this doorbell stopped. It fails the job itself,
 * and core's Worker may still run it: nothing was lost.
 */
const over = (name: string, job: JobWithMetadata<unknown>, error: unknown): JobOutcome => {
  log.warn(factsOf(name, job, error), 'pg-boss ended the attempt of a job');

  return { id: job.id, status: 'failed', output: { message: describeError(error) } };
};

/**
 * Hands a claimed job to core's Worker, and answers how it ended for pg-boss. A Worker that is gone
 * (out of memory or CPU time, a reset, a lost connection), throws or answers nothing has ended the
 * attempt: it fails at once and is tried again, instead of staying `active` until its time is over.
 */
export const dispatcher = ({ bound, boss, calls }: Dispatch) => {
  const { JOBS, FAILURES } = bound;

  const lost = async (name: string, job: JobWithMetadata<unknown>, error: unknown) => {
    const facts = factsOf(name, job, error);
    const db = boss.getDb();

    // Core's Worker does this for a job that fails (`settleJob`); this one it can't have done.
    const stopped = await spare(
      (text, values) => db.executeSql(text, values),
      name,
      job,
      false,
    ).catch((err: unknown) => {
      log.error({ ...facts, err }, 'could not keep a job of a closed workspace');

      return false;
    });

    const orgId = orgOf(job);

    if (stopped) log.info(facts, 'job stopped: it goes on when its workspace is open again');
    else if (isLastAttempt(job)) {
      log.error(facts, 'job gave up: its Worker was lost');

      if (orgId) FAILURES?.writeDataPoint({ indexes: [orgId], blobs: [name, 'job'] });
    } else log.warn(facts, 'the Worker of a job was lost; retrying');

    const output = { message: describeError(error) };

    // pg-boss settles jobs it fetched together once all have ended: this one needn't wait for a slow
    // one beside it. It counts the attempt, so settling it again changes nothing.
    await boss.fail(name, job, output).catch((err: unknown) => {
      log.error({ ...facts, err }, 'could not fail a job at once');
    });

    return { id: job.id, status: 'failed', output, stopped } satisfies JobOutcome;
  };

  return async (name: string, claimed: JobWithMetadata<unknown>): Promise<JobOutcome> => {
    const { signal, ...job } = claimed;

    try {
      await calls.take(signal);

      const answer = await inTime(JOBS.runJob(name, job), signal);

      if (!isOutcomeOf(job.id, answer)) throw new Error('its Worker did not say how it ended');

      return answer;
    } catch (error) {
      return signal.aborted ? over(name, claimed, error) : lost(name, claimed, error);
    }
  };
};

export type RunClaimed = ReturnType<typeof dispatcher>;
