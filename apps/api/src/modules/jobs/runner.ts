import { connectionSettings, getPool, QUEUE_SCHEMA } from '@erxes/core-db';
import { PgBoss, systemClock } from 'pg-boss';
import { config } from '~/config';
import { countFailure } from '~/lib/failures';
import { onWorkers } from '~/lib/platform';
import { logger } from '~/logger';
import {
  describeError,
  JobData,
  type JobQueue,
  joined,
  own,
  queue,
  type RunningJob,
  WorkspaceClosed,
} from './jobs';

const log = logger.child({ component: 'jobs' });

/** The queues this server knows how to work. */
const queues = new Map<string, JobQueue>();

/** Creates the queues (or brings their settings up to date) and their schedules. */
export const addQueues = async (list: JobQueue[], { schedule }: { schedule: boolean }) => {
  const boss = queue();

  const add = async ({ name, options }: JobQueue) => {
    await boss.createQueue(name, options);

    // createQueue leaves an existing queue alone; its policy never changes.
    const { policy: _policy, ...settings } = options;

    await boss.updateQueue(name, settings);
  };

  // A dead letter queue comes before the queue that names it.
  await Promise.all(list.filter(({ options }) => !options.deadLetter).map(add));
  await Promise.all(list.filter(({ options }) => options.deadLetter).map(add));

  for (const item of list) queues.set(item.name, item);

  if (schedule)
    await Promise.all(
      list.flatMap(({ name, cron }) =>
        cron ? [boss.schedule(name, cron, null, { tz: 'UTC' })] : [],
      ),
    );
};

/**
 * One more attempt for a job on its last one that stopped or failed because its organisation was
 * closed. Postgres then holds it, and doesn't count this attempt (`core_hold_job`). A job that is
 * never tried twice isn't here either, unless it stopped by itself.
 */
const spare = async (name: string, job: RunningJob, stopped: boolean) => {
  const orgId = JobData.safeParse(job.data).data?.orgId;
  const lastOfSeveral = job.retryLimit > 0 && job.retryCount >= job.retryLimit;

  if (!orgId || (!stopped && !lastOfSeveral)) return false;

  const { rowCount } = await getPool().query(
    `update ${QUEUE_SCHEMA}.job set retry_limit = retry_limit + 1
     where name = $1 and id = $2::uuid and state = 'active' and retry_count = $3
       and ($4 or not core_workspace_open($5))`,
    [name, job.id, job.retryCount, stopped, orgId],
  );

  return Boolean(rowCount);
};

/** Runs one job: its outcome for pg-boss, the error stored as its output (the failures list shows it). */
const settle = async (name: string, job: RunningJob) => {
  try {
    const known = queues.get(name);

    if (!known) throw new Error(`no queue named ${name} runs here`);

    await known.run(job);

    return { id: job.id, status: 'completed' as const };
  } catch (error) {
    const facts = { queue: name, job: job.id, attempt: job.retryCount + 1, err: error };

    const stopped = error instanceof WorkspaceClosed;

    const spared = await spare(name, job, stopped).catch((err: unknown) => {
      log.error({ ...facts, err }, 'could not keep a job of a closed workspace');

      return false;
    });

    if (stopped || spared)
      log.info(facts, 'job stopped: it goes on when its workspace is open again');
    else if (job.retryCount >= job.retryLimit) {
      log.error(facts, 'job gave up');
      countFailure(name, 'job', JobData.safeParse(job.data).data?.orgId);
    } else log.warn(facts, 'job failed; retrying');

    return { id: job.id, status: 'failed' as const, output: { message: describeError(error) } };
  }
};

/** Jobs one worker fetches together. It fetches again at once after a full batch, of 2 or more. */
const BATCH = 2;

/**
 * How a queue is worked. Several workers with small batches, so a slow job holds up one other at
 * most. Where many organisations share the server, one that queues thousands of jobs leaves workers
 * for the rest; so does any group with a share of its own (`perGroup`).
 */
const workersOf = ({ concurrency, perGroup }: JobQueue) => {
  if (concurrency < BATCH) return { batchSize: 1, localConcurrency: 1 };

  return config.auth.multiOrg || perGroup
    ? {
        batchSize: BATCH,
        localConcurrency: concurrency,
        localGroupConcurrency: perGroup ?? Math.ceil(concurrency / 2),
      }
    : { batchSize: BATCH, localConcurrency: Math.ceil(concurrency / BATCH) };
};

/**
 * Starts the workers of every queue (`workersOf`): each runs what it fetched together and settles
 * each on its own. NOTIFY wakes them when a job is added; jobs that come due later (delays, retries)
 * wait for their 5 s poll. `stopWorkers` waits for the jobs in progress.
 */
export const startWorkers = async () => {
  const boss = queue();

  await Promise.all(
    [...queues.values()].map((item) =>
      boss.work(
        item.name,
        {
          includeMetadata: true,
          ...workersOf(item),
          perJobResults: true,
          burstWhenBatchFull: true,
          notifyPollingIntervalSeconds: 5,
        },
        (jobs) => Promise.all(jobs.map((job) => settle(item.name, job))),
      ),
    ),
  );
};

export const stopWorkers = () =>
  Promise.all([...queues.keys()].map((name) => queue().offWork(name, { wait: true })));

/** `pnpm db:migrate` (runMigrations) installs and upgrades the schema as the owner. */
const INSTALLED = { schema: QUEUE_SCHEMA, migrate: false } as const;

/** These create tables or rebuild indexes, which the runtime role may not. */
const NO_DDL = { persistQueueStats: false, reindex: false } as const;

const connect = async (boss: PgBoss) => {
  boss.on('error', (error) => log.error({ err: error }, 'job queue error'));
  boss.on('warning', (warning) => log.warn({ warning }, 'job queue warning'));

  await boss.start();

  return boss;
};

/**
 * For a server that only adds jobs, as each Worker's request does, over core's pool: another one ran
 * `startJobs`. It is kept once it is ready, and then opens and repeats nothing by itself.
 */
export const joinJobs = async () => {
  joined.boss ??= await connect(
    new PgBoss({
      ...INSTALLED,
      ...NO_DDL,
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
 * (scripts, tests until they settle).
 */
export const startJobs = async (list: JobQueue[], { work }: { work: boolean }) => {
  const next = new PgBoss({
    ...connectionSettings(),
    application_name: 'erxes-core-jobs',
    max: work ? 5 : 2,
    ...INSTALLED,
    ...NO_DDL,
    supervise: work,
    schedule: work,
    // Its load report reads the process's CPU time, which a Worker doesn't tell.
    registerInstance: !onWorkers,
    // Wakes workers when a job is added (tests start theirs later, in settle()).
    useListenNotify: true,
  });

  own().boss = await connect(next);
  await addQueues(list, { schedule: work });

  if (work) await startWorkers();
};

/**
 * Stops the workers after the jobs in progress (up to `timeout` ms), then disconnects.
 * The queue stays reachable until then: those jobs still complete and enqueue.
 */
export const stopJobs = async (timeout = 30_000) => {
  await own().boss?.stop({ graceful: true, timeout });
  own().boss = null;
  queues.clear();
};
