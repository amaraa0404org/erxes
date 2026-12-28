import {
  customers,
  type DbOptions,
  endRequestPool,
  newId,
  perRequest,
  withOrg,
} from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { repeatWhile } from '~/lib/sequence';
import { defineJob, type JobQueue, WorkspaceClosed } from '~/modules/jobs/jobs';

/**
 * Queues only the tests' `JobWorker` has (`./worker.entry.ts`): the doorbell hears of them there.
 */

/** What becomes of the Worker that runs a job. */
const Fault = z.literal([
  /** Its call fails. */
  'throws',
  /** It is stopped, as one that is out of memory or CPU time is. */
  'killed',
  /** The same, once the job's organisation is closed. */
  'killed-when-closed',
  /** It answers, but not how the job ended. */
  'silent',
]);

/** `breaks`: how many attempts end that way. */
const Broken = z.object({ fault: Fault, breaks: z.number() });

const RETRY = { attempts: 3, delay: 1, maxDelay: 1 };

export const breakingJob = defineJob({
  queue: 'test.breaking',
  payload: Broken,
  retry: RETRY,
  handle: async () => {},
});

/** What ends `job`'s Worker now, if anything does. */
export const faultOf = (job: { data: unknown; retryCount: number }) => {
  const { data } = z.object({ payload: Broken }).safeParse(job.data);

  return data && job.retryCount < data.payload.breaks ? data.payload.fault : null;
};

/** Adds a customer in the transaction that ends it; `fails` throws after it. */
export const atomicJob = defineJob({
  queue: 'test.atomic',
  payload: z.object({ name: z.string(), fails: z.boolean() }),
  retry: { ...RETRY, attempts: 1 },
  atomic: true,
  handle: async ({ orgId, payload }, tx) => {
    await tx.insert(customers).values({ id: newId(), orgId, firstName: payload.name });

    if (payload.fails) throw new Error('fails after its write');
  },
});

/** Adds a customer and ends itself in one transaction. */
export const finishingJob = defineJob({
  queue: 'test.finishing',
  payload: z.object({ name: z.string() }),
  retry: RETRY,
  handle: ({ orgId, payload, finish }) =>
    withOrg(orgId, async (tx) => {
      await tx.insert(customers).values({ id: newId(), orgId, firstName: payload.name });
      await finish(tx);
    }),
});

const isOpen = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute<{ open: boolean }>(
      sql`select core_workspace_open(${orgId}) as open`,
    );

    return rows[0]?.open ?? false;
  });

/** Ends once the organisation is closed. */
const closing = (orgId: string) =>
  repeatWhile(200, async () => {
    if (!(await isOpen(orgId))) return false;

    await sleep(100);

    return true;
  });

/** The same outside a job, on connections of its own. */
export const closed = (orgId: string, database: DbOptions) =>
  perRequest(async () => {
    await closing(orgId);
    await endRequestPool();
  }, database);

/** Stops in the middle once its organisation is closed, and ends when it runs again. */
export const stoppingJob = defineJob({
  queue: 'test.stopping',
  payload: z.object({ name: z.string() }),
  retry: { ...RETRY, attempts: 1 },
  handle: async ({ orgId, payload }) => {
    const begun = await withOrg(orgId, async (tx) => {
      const [row] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.firstName, payload.name));

      if (!row) await tx.insert(customers).values({ id: newId(), orgId, firstName: payload.name });

      return Boolean(row);
    });

    if (begun) return;

    await closing(orgId);

    throw new WorkspaceClosed();
  },
});

/** One that only the deploys after the first have. */
export const laterJob = defineJob({
  queue: 'test.later',
  payload: z.object({}),
  retry: RETRY,
  handle: async () => {},
});

/** One that only the first deploy has, on a schedule that is never due in a test. */
export const EARLIER: JobQueue = {
  name: 'test.earlier',
  options: { retryLimit: 1, notify: true },
  concurrency: 1,
  cron: '0 0 29 2 *',
  run: async () => {},
};

export const TEST_JOBS = [breakingJob, atomicJob, finishingJob, stoppingJob].flatMap(
  ({ queues }) => queues,
);
