import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

/** How many connections there are of this name. */
const connections = async (name: string) => {
  const { rows } = await adminDb().execute<{ count: number }>(sql`
    select count(*)::int as count from pg_stat_activity
    where datname = current_database() and application_name = ${name}
  `);

  return rows[0]?.count;
};

/** A background core and a doorbell in Cloudflare's own runtime that get no alarms and no cron any more. */
describe('an object that Cloudflare replaced', { timeout: 150_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, replaceCore, replaceDoorbell } = useWorkers(t);
  const jobs = { done: 0 };

  const receiver = createServer((req, res) => {
    req.resume();
    jobs.done += 1;
    res.writeHead(200).end('ok');
  });

  beforeAll(async () => {
    receiver.listen(0);
    await once(receiver, 'listening');

    const address = receiver.address();

    if (address === null || typeof address === 'string') throw new Error('no TCP port');

    await owner().webhooks.create({
      url: `http://127.0.0.1:${address.port}/hook`,
      eventTypes: ['core.company.created'],
    });
  });

  afterAll(() => {
    receiver.closeAllConnections();
    receiver.close();
  });

  it('ends its LISTEN and its claims', async () => {
    await owner().companies.create({ primaryName: 'Before' });
    await vi.waitFor(() => expect(jobs.done).toBe(1), { timeout: 30_000 });
    expect(await connections('erxes-core-live')).toBe(1);
    expect(await connections('erxes-doorbell')).toBeGreaterThan(1);

    await Promise.all([replaceCore(), replaceDoorbell()]);

    // Each ends 75 s after its last tick.
    await Promise.all(
      ['erxes-core-live', 'erxes-doorbell'].map((name) =>
        vi.waitFor(async () => expect(await connections(name)).toBe(0), {
          timeout: 90_000,
          interval: 500,
        }),
      ),
    );

    await owner().companies.create({ primaryName: 'After' });
    await sleep(5000);
    expect(jobs.done).toBe(1);
  });
});
