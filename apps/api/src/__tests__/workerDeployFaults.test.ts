import { schema, withSystem } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { follow, liveText, messagesOf, textOf, userMessage } from './assistantChat';
import { useTestDatabase } from './db';
import { connectProvider } from './fakeModel';
import { useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

const MINUTE_MS = 60_000;

/** How many agents are open, as the doorbell knows them. */
const openOf = (health: unknown) => z.object({ agents: z.number() }).parse(health).agents;

/** What a call may take, also on a busy computer. */
const SLOWEST_MS = 5000;

const LONG = Array.from({ length: 80 }, (_, index) => `w${index} `).join('');

const { agentDurableMetadata: metadata } = schema;

/** Core in Cloudflare's own runtime when a deploy, or a Worker beside it, doesn't work. */
describe('a deploy that goes wrong', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const workers = useWorkers(t, { deploys: 4, broken: [1] });
  const { worker, owner, model, deploy, cron, crash, turnOf, doorbell, doorbellFault } = workers;
  /** The deploy that repaired what the one before broke. */
  let repaired = '';

  /** Asks core once: how it answered, and how long that took. */
  const call = async () => {
    const headers = worker.headers(await t.token());
    const from = Date.now();
    const answer = await fetch(worker.url('/core/v1/customers?limit=1'), { headers });

    await answer.text();

    return { status: answer.status, ms: Date.now() - from };
  };

  const send = async (text: string, threadId?: string) =>
    (await owner().assistant.send({ threadId, model: 'kimi-k3', message: userMessage(text) }))
      .threadId;

  const answered = async (threadId: string, text: string) => {
    const view = await vi.waitFor(
      () => follow(owner(), threadId, (seen) => textOf(seen) === text),
      { timeout: 30_000, interval: 500 },
    );

    return messagesOf(view).filter(({ role }) => role === 'user').length;
  };

  beforeAll(() => connectProvider(owner(), WORKER_MODEL_KEY));

  it('leaves open conversations and other calls be when its agents can’t start', async () => {
    model().script(() => ({ text: LONG, delayMs: 100 }));

    const open = await send('Before');

    await follow(owner(), open, (view) => liveText(view).includes('w9'));
    await deploy();
    model().script(() => ({ text: 'Repaired.' }));

    await expect(send('Now')).rejects.toMatchObject({ status: 500 });
    expect(await call()).toMatchObject({ status: 200 });
    expect(await answered(open, LONG)).toBe(1);

    repaired = await deploy();
    expect(await answered(await send('Again'), 'Repaired.')).toBe(1);
  });

  it.each(['fails', 'hangs'] as const)(
    'has agents answer in time while the doorbell %s',
    async (how) => {
      await doorbellFault(how);
      model().script(() => ({ text: `Though it ${how}.` }));

      const from = Date.now();

      expect(await answered(await send('Go'), `Though it ${how}.`)).toBe(1);
      expect(Date.now() - from).toBeLessThan(SLOWEST_MS);

      const answers = await Promise.all(Array.from({ length: 10 }, call));

      expect(answers.filter(({ status }) => status !== 200)).toEqual([]);
      expect(Math.max(...answers.map(({ ms }) => ms))).toBeLessThan(SLOWEST_MS);

      await doorbellFault('answers');
      // An open one asks again at its next tick.
      await vi.waitFor(async () => expect(openOf(await doorbell())).toBeGreaterThan(0), {
        timeout: 50_000,
        interval: 500,
      });
    },
  );

  it('tells the background core of a deploy before agents had objects to end', async () => {
    await cron();
    expect(await turnOf(repaired)).toBe('runs');
    await deploy();
    expect(await turnOf(repaired)).toBe('runs');
    await cron();
    expect(await turnOf(repaired)).toBe('replaced');
  });

  it('hands that core what is said in a conversation it still has open', async () => {
    model().script(() => ({ text: 'Mine.' }));

    const threadId = await send('One');
    const storageKey = `assistant:${threadId}`;

    await answered(threadId, 'Mine.');
    await crash({ losesAlarm: true });
    await withSystem('test: an older core has it', (tx) =>
      tx
        .update(metadata)
        .set({
          leaseOwner: '2020-01-01T00:00:00.000Z/background:abc',
          leaseUntil: new Date(Date.now() + MINUTE_MS),
        })
        .where(eq(metadata.storageKey, storageKey)),
    );

    await send('Two', threadId);
    expect(await workers.handed()).toEqual([expect.any(String)]);
  });
});
