import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { BACKGROUND, coreOfOrg } from '~/worker/route';
import { adminDb, useTestDatabase } from './db';
import { openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

/** How many background cores listen for live updates. */
const listening = async () => {
  const { rows } = await adminDb().execute<{ count: number }>(sql`
    select count(*)::int as count from pg_stat_activity
    where datname = current_database() and application_name = 'erxes-core-live'
  `);

  return rows[0]?.count;
};

/** Cores in Cloudflare's own runtime that get no alarms and no cron any more, only calls. */
describe('a core that Cloudflare replaced', { timeout: 150_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, owner, replaceCore } = useWorkers(t);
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

  it('ends its streams and, as the background core, its jobs and its LISTEN', async () => {
    const stream = await openStream(
      worker.url('/core/v1/stream'),
      worker.headers(await t.token(t.ids.member)),
    );

    await stream.next('hello');
    await owner().companies.create({ primaryName: 'Before' });
    await vi.waitFor(() => expect(jobs.done).toBe(1), { timeout: 30_000 });
    expect(await listening()).toBe(1);

    await Promise.all([replaceCore(coreOfOrg(t.ids.org)), replaceCore(BACKGROUND)]);
    await stream.ended;
    await vi.waitFor(async () => expect(await listening()).toBe(0), {
      timeout: 60_000,
      interval: 500,
    });

    await owner().companies.create({ primaryName: 'After' });
    await sleep(5000);
    expect(jobs.done).toBe(1);
  });
});
