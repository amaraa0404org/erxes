import { customers, entitlements, type Transaction, withOrg } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { JOBS } from '~/modules/jobs/registry';
import { adminDb, useTestDatabase } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { useTwoOrgs } from './support';
import {
  atomicJob,
  breakingJob,
  EARLIER,
  finishingJob,
  stoppingJob,
  TEST_JOBS,
} from './workerJobs';
import { useWorkers } from './workers';

/** Less than the 5 s after which a worker looks for jobs unasked. */
const WOKEN_MS = 2000;

/** Less than any queue here lets an attempt run: a lost one is over long before. */
const SOON = { timeout: 15_000, interval: 100 };

type Row = { state: string; tries: number; blocked: boolean; message: string | null };

const jobRow = async (id: string | null | undefined) => {
  const { rows } = await adminDb().execute<Row>(sql`
    select state::text, retry_count as tries, blocked, output ->> 'message' as message
    from core_queue.job where id = ${id}::uuid
  `);

  return rows[0];
};

const connections = async (where = sql`true`) => {
  const { rows } = await adminDb().execute<{ name: string }>(sql`
    select application_name as name from pg_stat_activity
    where datname = current_database() and ${where}
  `);

  return rows.map(({ name }) => name);
};

/** The connections of requests and jobs: only they log in as the runtime role, as through Hyperdrive. */
const throughHyperdrive = () => connections(sql`usename = ${TEST_RUNTIME_ROLE}`);

/** The job's row, once it is as it should be. */
const rowWhen = (id: string | null | undefined, is: (row: Row) => boolean) =>
  vi.waitFor(async () => {
    const row = await jobRow(id);

    if (!row || !is(row)) throw new Error(`the job is ${JSON.stringify(row)}`);

    return row;
  }, SOON);

const ended = (id: string | null | undefined) =>
  rowWhen(id, ({ state }) => state === 'completed' || state === 'failed');

/** The doorbell's Worker claims jobs, and core's runs them, both in Cloudflare's own runtime. */
describe('the doorbell on Cloudflare Workers', { timeout: 90_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, doorbell } = useWorkers(t);
  const delivered: string[] = [];

  const receiver = createServer((req, res) => {
    let body = '';

    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      delivered.push(body);
      res.writeHead(200).end('ok');
    });
  });

  const add = <T>(work: (tx: Transaction) => Promise<T>) => withOrg(t.ids.org, work);

  const breaking = (
    fault: Parameters<typeof breakingJob.enqueue>[1]['payload']['fault'],
    breaks: number,
  ) => add((tx) => breakingJob.enqueue(tx, { orgId: t.ids.org, payload: { fault, breaks } }));

  const named = async (name: string) =>
    (await add((tx) => tx.select().from(customers).where(eq(customers.firstName, name)))).length;

  const standing = (orgStatus: 'active' | 'suspended') =>
    add((tx) =>
      tx
        .insert(entitlements)
        .values({ orgId: t.ids.org, orgStatus })
        .onConflictDoUpdate({ target: entitlements.orgId, set: { orgStatus } }),
    );

  beforeAll(async () => {
    receiver.listen(0);
    await once(receiver, 'listening');
  });

  afterAll(() => {
    receiver.closeAllConnections();
    receiver.close();
  });

  it('works the queues core tells it, and knows none itself', async () => {
    await vi.waitFor(async () => expect(await doorbell()).toMatchObject({ running: true }), {
      timeout: 30_000,
      interval: 500,
    });

    const { rows } = await adminDb().execute<{ name: string; retries: number; notify: boolean }>(
      sql`select name, retry_limit as retries, notify from core_queue.queue where name like 'test.%' order by name`,
    );

    expect(rows).toEqual(
      [...TEST_JOBS, EARLIER]
        .map(({ name, options }) => ({
          name,
          retries: options.retryLimit,
          notify: true,
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    );

    const { rows: schedules } = await adminDb().execute<{ name: string; cron: string }>(
      sql`select name, cron from core_queue.schedule order by name`,
    );

    expect(schedules).toEqual(
      expect.arrayContaining(JOBS.flatMap(({ name, cron }) => (cron ? [{ name, cron }] : []))),
    );
  });

  it('runs what a request adds at once, and leaves no connection behind', async () => {
    const address = receiver.address();

    if (address === null || typeof address === 'string') throw new Error('no TCP port');

    await owner().webhooks.create({
      url: `http://127.0.0.1:${address.port}/hook`,
      eventTypes: ['core.company.created'],
    });

    for (const primaryName of ['One', 'Two', 'Three', 'Four']) {
      const from = Date.now();

      await owner().companies.create({ primaryName });
      await vi.waitFor(
        () => expect(delivered.some((body) => body.includes(`"${primaryName}"`))).toBe(true),
        SOON,
      );
      expect(Date.now() - from).toBeLessThan(2 * WOKEN_MS);
    }

    // The receiver has a call before its job has ended.
    const waits = await vi.waitFor(async () => {
      const { rows } = await adminDb().execute<{ state: string; waited: number }>(sql`
        select state::text, (extract(epoch from started_on - created_on) * 1000)::int as waited
        from core_queue.job where name = 'webhook.deliver'
      `);

      expect(rows.map(({ state }) => state)).toEqual(Array(4).fill('completed'));

      return rows.map(({ waited }) => waited);
    }, SOON);

    expect(Math.max(...waits)).toBeLessThan(WOKEN_MS);

    await vi.waitFor(async () => expect(await throughHyperdrive()).toEqual([]), SOON);
    // The doorbell's own stay: one listens for jobs, one for live updates.
    expect(
      (await connections()).filter((name) => name === 'erxes-doorbell').length,
    ).toBeLessThanOrEqual(7);
  });

  it('ends an atomic job in the transaction of its writes', async () => {
    const [good, bad] = await add((tx) =>
      atomicJob.enqueueAll(tx, [
        { orgId: t.ids.org, payload: { name: 'Atomic', fails: false } },
        { orgId: t.ids.org, payload: { name: 'Undone', fails: true } },
      ]),
    );

    expect(await ended(good)).toMatchObject({ state: 'completed', tries: 0 });
    expect(await ended(bad)).toMatchObject({ state: 'failed', message: 'fails after its write' });
    expect(await named('Atomic')).toBe(1);
    expect(await named('Undone')).toBe(0);
  });

  it('leaves a job that ended itself as it is', async () => {
    const id = await add((tx) =>
      finishingJob.enqueue(tx, { orgId: t.ids.org, payload: { name: 'Finished' } }),
    );

    expect(await ended(id)).toMatchObject({ state: 'completed', tries: 0 });
    expect(await named('Finished')).toBe(1);
  });

  it.each([
    ['throws', 'a test broke this call'],
    ['killed', 'a test stopped this Worker'],
    ['silent', 'its Worker did not say how it ended'],
  ] as const)('fails an attempt at once when its Worker %s', async (fault, message) => {
    const [first, always] = await Promise.all([breaking(fault, 1), breaking(fault, 3)]);

    // The queue lets an attempt run for two minutes: neither waits for that.
    expect(await ended(first)).toMatchObject({ state: 'completed', tries: 1 });
    expect(await ended(always)).toMatchObject({ state: 'failed', tries: 2, message });
  });

  it('keeps the attempt of a job whose workspace closes, and goes on when it opens', async () => {
    const stops = await add((tx) =>
      stoppingJob.enqueue(tx, { orgId: t.ids.org, payload: { name: 'Stopped' } }),
    );

    const killed = await breaking('killed-when-closed', 3);

    for (const id of [stops, killed]) await rowWhen(id, ({ state }) => state === 'active');
    await standing('suspended');

    const during = await breaking('throws', 0);

    for (const id of [stops, killed, during])
      expect(await rowWhen(id, ({ blocked }) => blocked)).toMatchObject({ tries: 0 });

    await adminDb().execute(
      sql`update core_queue.job set data = jsonb_set(data, '{payload,breaks}', '0') where id = ${killed}::uuid`,
    );
    await standing('active');

    for (const id of [stops, killed, during])
      expect(await ended(id)).toMatchObject({ state: 'completed' });
  });
});
