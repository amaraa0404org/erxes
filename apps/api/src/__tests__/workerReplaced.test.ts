import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { follow, liveText, userMessage } from './assistantChat';
import { connections } from './connections';
import { useTestDatabase } from './db';
import { connectProvider } from './fakeModel';
import { useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

/** An answer that takes longer to write than the test does. */
const LONG = Array.from({ length: 3000 }, (_, index) => `w${index} `).join('');

/** An agent and a doorbell in Cloudflare's own runtime that get no alarms and no cron any more. */
describe('an object that Cloudflare replaced', { timeout: 150_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, model, replaceAgents, replaceDoorbell } = useWorkers(t);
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

    await connectProvider(owner(), WORKER_MODEL_KEY);
    await owner().webhooks.create({
      url: `http://127.0.0.1:${address.port}/hook`,
      eventTypes: ['core.company.created'],
    });
  });

  afterAll(() => {
    receiver.closeAllConnections();
    receiver.close();
  });

  it('ends its answer, its LISTEN and its claims', async () => {
    model().script(() => ({ text: LONG, delayMs: 100 }));

    const { threadId } = await owner().assistant.send({
      model: 'kimi-k3',
      message: userMessage('Go'),
    });

    await follow(owner(), threadId, (view) => liveText(view).includes('w9'));
    await owner().companies.create({ primaryName: 'Before' });
    await vi.waitFor(() => expect(jobs.done).toBe(1), { timeout: 30_000 });
    expect(await connections('erxes-agent')).toBeGreaterThan(0);
    expect(await connections('erxes-doorbell')).toBeGreaterThan(1);

    await Promise.all([replaceAgents(), replaceDoorbell()]);

    // Each ends 75 s after its last tick.
    await Promise.all(
      ['erxes-agent', 'erxes-doorbell'].map((name) =>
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
