import { connectionSettings, getPool } from '@erxes/core-db';
import { PgBoss, systemClock } from 'pg-boss';
import { config } from '~/config';
import { countFailure } from '~/lib/failures';
import { logger } from '~/logger';
import { type JobQueue, joined, own, queue, WorkspaceClosed } from './jobs';
import {
  createQueues,
  describeError,
  isLastAttempt,
  type JobOutcome,
  orgOf,
  QUEUE_SETTINGS,
  type QueueSpec,
  type RunningJob,
  spare,
  workQueue,
} from './queues';

const log = logger.child({ component: 'jobs' });

/** The queues this server knows how to work. */
const queues = new Map<string, JobQueue>();

/** Creates the queues (or brings their settings up to date) and their schedules. */
export const addQueues = async (list: JobQueue[], how: { schedule: boolean }) => {
  await createQueues(queue(), list, how);

  for (const item of list) queues.set(item.name, item);
};

/** Where many organisations share the server, each has its share of a queue's workers. */
export const specOf = ({ run: _run, ...spec }: JobQueue): QueueSpec => ({
  ...spec,
  perGroup: spec.perGroup ?? (config.auth.multiOrg ? Math.ceil(spec.concurrency / 2) : undefined),
});

/** Runs one job of `known`: its outcome for pg-boss, the error stored as its output (the failures list shows it). */
export const settleJob = async (
  known: JobQueue | undefined,
  name: string,
  job: RunningJob,
): Promise<JobOutcome> => {
  try {
    if (!known) throw new Error(`no queue named ${name} runs here`);

    await known.run(job);

    return { id: job.id, status: 'completed' };
  } catch (error) {
    const facts = { queue: name, job: job.id, attempt: job.retryCount + 1, err: error };
    const isClosed = error instanceof WorkspaceClosed;

    const spared = await spare(
      (text, values) => getPool().query(text, values),
      name,
      job,
      isClosed,
    ).catch((err: unknown) => {
      log.error({ ...facts, err }, 'could not keep a job of a closed workspace');

      return false;
    });

    const stopped = isClosed || spared;

    if (stopped) log.info(facts, 'job stopped: it goes on when its workspace is open again');
    else if (isLastAttempt(job)) {
      log.error(facts, 'job gave up');
      countFailure(name, 'job', orgOf(job));
    } else log.warn(facts, 'job failed; retrying');

    return { id: job.id, status: 'failed', output: { message: describeError(error) }, stopped };
  }
};

/** Starts the workers of every queue (`workQueue`). `stopWorkers` waits for the jobs in progress. */
export const startWorkers = async () => {
  await Promise.all(
    [...queues.values()].map((item) =>
      workQueue(queue(), specOf(item), (job) => settleJob(item, item.name, job)),
    ),
  );
};

export const stopWorkers = () =>
  Promise.all([...queues.keys()].map((name) => queue().offWork(name, { wait: true })));

const connect = async (boss: PgBoss) => {
  boss.on('error', (error) => log.error({ err: error }, 'job queue error'));
  boss.on('warning', (warning) => log.warn({ warning }, 'job queue warning'));

  await boss.start();

  return boss;
};

/**
 * For a server that only adds jobs, as each Worker's request does, over core's pool: another one
 * claims them. It is kept once it is ready, and then opens and repeats nothing by itself.
 */
export const joinJobs = async () => {
  joined.boss ??= await connect(
    new PgBoss({
      ...QUEUE_SETTINGS,
      db: { executeSql: (text, values) => getPool().query(text, values) },
      supervise: false,
      schedule: false,
      registerInstance: false,
      clock: { ...systemClock, setInterval: () => null },
    }),
  );
};

/**
 * Connects to the queue and creates every queue. `work` also runs them and
 * their schedules (the API server); without it, only enqueueing works
 * (scripts, tests until they settle). On Workers the doorbell does this instead
 * (`src/worker/doorbell`).
 */
export const startJobs = async (list: JobQueue[], { work }: { work: boolean }) => {
  const next = new PgBoss({
    ...connectionSettings(),
    application_name: 'erxes-core-jobs',
    max: work ? 5 : 2,
    ...QUEUE_SETTINGS,
    supervise: work,
    schedule: work,
    // Wakes workers when a job is added (tests start theirs later, in settle()).
    useListenNotify: true,
  });

  own().boss = await connect(next);
  await addQueues(list, { schedule: work });

  if (work) await startWorkers();
};

/**
 * Stops the workers after the jobs in progress (up to 30 s), then disconnects.
 * The queue stays reachable until then: those jobs still complete and enqueue.
 */
export const stopJobs = async () => {
  await own().boss?.stop({ graceful: true, timeout: 30_000 });
  own().boss = null;
  queues.clear();
};
