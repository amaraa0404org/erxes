import { sql } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import { adminDb } from './db';

/** pg-boss's states of a job that hasn't started yet: new, or waiting for its retry. */
const waiting = sql`state::text in (${sql.join(
  ['created', 'retry'].map((state) => sql`${state}`),
  sql`, `,
)})`;

/** Whether work is left: a job that is due (a closed organisation's are held), or one running. */
const pending = async (names?: string[]) => {
  const { rows } = await adminDb().execute<{ pending: boolean }>(sql`
    select exists (
      select 1 from core_queue.job
      where ((${waiting} and start_after <= now() and not blocked) or state = 'active')
        and ${names ? sql`name = any(${sql.param(names)})` : sql`true`}
    ) as pending
  `);

  return rows[0]?.pending ?? false;
};

const untilDone = async (timeoutMs: number, names?: string[]) => {
  const deadline = Date.now() + timeoutMs;

  while (await pending(names)) {
    if (Date.now() > deadline) throw new Error(`jobs still pending after ${timeoutMs} ms`);
    await sleep(25);
  }
};

/**
 * Runs the workers until no job is due or running: events become timeline
 * entries, notifications, automation runs, webhook deliveries; runs take their
 * steps. Work scheduled for later (delays, retries with backoff) stays
 * scheduled.
 */
export const settle = async (timeoutMs = 60_000) => {
  const { startWorkers, stopWorkers } = await import('~/modules/jobs/runner');

  await startWorkers();

  try {
    await untilDone(timeoutMs);
  } finally {
    await stopWorkers();
  }
};

/** Runs the workers of these queues alone, as `settle`. */
export const settleOnly = async (names: string[], timeoutMs = 60_000) => {
  const { queue } = await import('~/modules/jobs/jobs');
  const { workQueue } = await import('~/modules/jobs/queues');
  const { JOBS } = await import('~/modules/jobs/registry');
  const { settleJob, specOf } = await import('~/modules/jobs/runner');
  const items = JOBS.filter(({ name }) => names.includes(name));

  await Promise.all(
    items.map((item) => workQueue(queue(), specOf(item), (job) => settleJob(item, item.name, job))),
  );

  try {
    await untilDone(timeoutMs, names);
  } finally {
    await Promise.all(names.map((name) => queue().offWork(name, { wait: true })));
  }
};

/** Delayed, waiting and retried jobs become due now (instead of waiting out their time). */
export const makeDue = () =>
  adminDb().execute(sql`update core_queue.job set start_after = now() where ${waiting}`);
