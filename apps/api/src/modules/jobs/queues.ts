import { QUEUE_SCHEMA } from '@erxes/core-db/queueSchema';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import type { JobResult, JobWithMetadata, PgBoss, Queue } from 'pg-boss';

/**
 * How pg-boss's queues are set up, worked and given up on, for whoever claims jobs: Node's server
 * (`./runner.ts`) and, on Workers, the doorbell (`src/worker/doorbell`). The doorbell is small and
 * knows no job, so nothing here imports core's settings, logger, database client or handlers.
 */

/** A job as it runs: pg-boss's, without the signal, which can't go to another server. */
export type RunningJob = Omit<JobWithMetadata<unknown>, 'signal'>;

/** A queue as plain data, without the code that runs its jobs. */
export interface QueueSpec {
  name: string;
  options: Omit<Queue, 'name'>;
  /**
   * How many jobs of this queue run at once; where many organisations share the server, twice as
   * many, and one organisation's half that number. A queue of one waits for the next poll after each
   * job, so a queue that can back up wants at least 2.
   */
  concurrency: number;
  /**
   * How many of one group (`group` on the job) run at once on one server, each queue's
   * `concurrency` then being its workers. Default: as above.
   */
  perGroup?: number;
  /** A cron schedule (UTC) that adds a job each time it comes due. */
  cron?: string;
  /** Why its jobs run in a closed organisation too (`Definition.whileClosed`). */
  whileClosed?: string;
}

/** How a job ended, for pg-boss, which keeps a failure's message. */
export interface JobOutcome extends JobResult<{ message: string }> {
  status: 'completed' | 'failed';
  /** It failed because its organisation was closed, and goes on once that is open. */
  stopped?: boolean;
}

/** What runs jobs for the doorbell: core's Worker (`JobWorker`, `src/worker/index.ts`). */
export interface JobsService {
  /** Another one after each deploy: its queues may be others. */
  version: () => Promise<string>;
  queues: () => Promise<QueueSpec[]>;
  /** Runs one job. Rejects when the Worker can't run jobs; a job that fails is an outcome. */
  runJob: (name: string, job: RunningJob) => Promise<JobOutcome>;
}

/** What every connection to the queue says: `pnpm db:migrate` installs its schema as the owner. */
export const QUEUE_SETTINGS = {
  schema: QUEUE_SCHEMA,
  migrate: false,
  // These create tables or rebuild indexes, which the runtime role may not.
  persistQueueStats: false,
  reindex: false,
} as const;

/** Creates the queues, or brings their settings up to date, and with `schedule` their schedules. */
export const createQueues = async (
  boss: PgBoss,
  list: QueueSpec[],
  { schedule }: { schedule: boolean },
) => {
  const add = async ({ name, options }: QueueSpec) => {
    await boss.createQueue(name, options);

    // createQueue leaves an existing queue alone; its policy never changes.
    const { policy: _policy, ...settings } = options;

    await boss.updateQueue(name, settings);
  };

  // A dead letter queue comes before the queue that names it.
  await Promise.all(list.filter(({ options }) => !options.deadLetter).map(add));
  await Promise.all(list.filter(({ options }) => options.deadLetter).map(add));

  if (schedule)
    await Promise.all(
      list.flatMap(({ name, cron }) =>
        cron ? [boss.schedule(name, cron, null, { tz: 'UTC' })] : [],
      ),
    );
};

/** Jobs one worker fetches together. It fetches again at once after a full batch, of 2 or more. */
const BATCH = 2;

/**
 * How a queue is worked. Several workers with small batches, so a slow job holds up one other at
 * most. One whose groups have a share (`perGroup`) leaves workers for the others.
 */
const workersOf = ({ concurrency, perGroup }: QueueSpec) => {
  if (concurrency < BATCH) return { batchSize: 1, localConcurrency: 1 };

  return perGroup
    ? { batchSize: BATCH, localConcurrency: concurrency, localGroupConcurrency: perGroup }
    : { batchSize: BATCH, localConcurrency: Math.ceil(concurrency / BATCH) };
};

/**
 * Starts the workers of a queue (`workersOf`): each runs what it fetched together with `settle`, and
 * settles each on its own. NOTIFY wakes them when a job is added; jobs that come due later (delays,
 * retries) wait for their 5 s poll.
 */
export const workQueue = (
  boss: PgBoss,
  spec: QueueSpec,
  settle: (job: JobWithMetadata<unknown>) => Promise<JobOutcome>,
) =>
  boss.work(
    spec.name,
    {
      includeMetadata: true,
      ...workersOf(spec),
      perJobResults: true,
      burstWhenBatchFull: true,
      notifyPollingIntervalSeconds: 5,
    },
    (jobs: JobWithMetadata<unknown>[]) => Promise.all(jobs.map(settle)),
  );

/** The organisation a job's data names. */
export const orgOf = ({ data }: RunningJob) =>
  typeof data === 'object' && data && 'orgId' in data && typeof data.orgId === 'string'
    ? data.orgId
    : null;

export const isLastAttempt = ({ retryCount, retryLimit }: RunningJob) => retryCount >= retryLimit;

type Query = (text: string, values: unknown[]) => Promise<{ rows: unknown[] }>;

/**
 * One more attempt for a job on its last one that stopped or failed because its organisation was
 * closed. Postgres then holds it, and doesn't count this attempt (`core_hold_job`). A job that is
 * never tried twice isn't here either, unless it stopped by itself. Answers whether it got one.
 */
export const spare = async (query: Query, name: string, job: RunningJob, stopped: boolean) => {
  const orgId = orgOf(job);

  if (!orgId || (!stopped && !(job.retryLimit > 0 && isLastAttempt(job)))) return false;

  const { rows } = await query(
    `update ${QUEUE_SCHEMA}.job set retry_limit = retry_limit + 1
     where name = $1 and id = $2::uuid and state = 'active' and retry_count = $3
       and ($4 or not core_workspace_open($5))
     returning id`,
    [name, job.id, job.retryCount, stopped, orgId],
  );

  return rows.length > 0;
};

/**
 * An error's message and up to three of its causes (Drizzle's "Failed query" hides why), without
 * the values of a statement that failed: it is stored and shown.
 */
export const describeError = (error: unknown) => {
  const parts: string[] = [];
  let current = withoutValues(error);

  for (let depth = 0; current && depth < 4; depth += 1) {
    if (current instanceof Error) {
      parts.push(current.message);
      current = current.cause;
    } else {
      parts.push(typeof current === 'string' ? current : JSON.stringify(current));
      current = undefined;
    }
  }

  return parts.join(' — ').slice(0, 2000);
};
