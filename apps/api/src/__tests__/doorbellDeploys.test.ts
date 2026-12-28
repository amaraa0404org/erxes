import { withOrg } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { useTwoOrgs } from './support';
import { breakingJob, laterJob } from './workerJobs';
import { useWorkers } from './workers';

const IN_TIME = { timeout: 30_000, interval: 250 };

const queueExists = async (name: string) => {
  const { rows } = await adminDb().execute(
    sql`select 1 from core_queue.queue where name = ${name}`,
  );

  return rows.length > 0;
};

const schedules = async () => {
  const { rows } = await adminDb().execute<{ name: string }>(
    sql`select name || key as name from core_queue.schedule where name like 'test.%' order by 1`,
  );

  return rows.map(({ name }) => name);
};

const jobRow = async (id: string | null) => {
  const { rows } = await adminDb().execute<{ state: string; tries: number }>(
    sql`select state::text, retry_count as tries from core_queue.job where id = ${id}::uuid`,
  );

  return rows[0];
};

/** The doorbell isn't deployed with core: it follows core's Worker to each new version. */
describe('the doorbell when core is deployed', { timeout: 90_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { deploy, cron, doorbell } = useWorkers(t, { deploys: 3, refused: [1] });

  const becomes = (expected: { running: boolean; jobs?: string | null }) =>
    vi.waitFor(async () => {
      const told = await doorbell();

      expect(told).toMatchObject(expected);
    }, IN_TIME);

  it('claims nothing while core’s Worker can run no job, and works a new version’s queues', async () => {
    const orgId = t.ids.org;

    const addBreaking = () =>
      withOrg(orgId, (tx) =>
        breakingJob.enqueue(tx, { orgId, payload: { fault: 'throws', breaks: 0 } }),
      );

    await becomes({ running: true });
    expect(await queueExists('test.breaking')).toBe(true);
    expect(await queueExists('test.later')).toBe(false);

    // One schedule this version has, one from before the doorbell started, and one of a plugin.
    await adminDb().execute(sql`
      insert into core_queue.schedule (name, key, cron, timezone)
      values ('test.breaking', '', '0 0 29 2 *', 'UTC'),
        ('test.breaking', '/hr/clock', '0 0 29 2 *', 'UTC')
    `);
    expect(await schedules()).toEqual(['test.breaking', 'test.breaking/hr/clock', 'test.earlier']);

    // One whose signing key is none: core refuses to start, and only its jobs would tell.
    await deploy();
    await cron().catch(() => undefined);
    await becomes({ running: false, jobs: null });

    const waits = await addBreaking();

    // Longer than a worker takes to look for jobs unasked.
    await sleep(7000);
    expect(await jobRow(waits)).toEqual({ state: 'created', tries: 0 });

    // One that has a queue more, and none on a schedule.
    const at = await deploy();

    await cron();
    await becomes({ running: true, jobs: `version of ${at}` });
    expect(await queueExists('test.later')).toBe(true);
    expect(await schedules()).toEqual(['test.breaking/hr/clock']);

    const later = await withOrg(orgId, (tx) => laterJob.enqueue(tx, { orgId, payload: {} }));

    for (const id of [waits, later])
      await vi.waitFor(
        async () => expect(await jobRow(id)).toEqual({ state: 'completed', tries: 0 }),
        IN_TIME,
      );
  });
});
