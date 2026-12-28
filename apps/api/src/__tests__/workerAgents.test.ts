import { setTimeout as sleep } from 'node:timers/promises';
import { schema, withSystem } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { follow, liveText, textOf, userMessage } from './assistantChat';
import { queue } from '~/modules/jobs/jobs';
import { useTestDatabase } from './db';
import { connectProvider } from './fakeModel';
import { useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

const LONG = Array.from({ length: 300 }, (_, index) => `w${index} `).join('');

const { agentDurableMetadata: metadata } = schema;

/** The minute a dead core keeps its conversation, over. */
const leaseRunsOut = (threadId: string) =>
  withSystem('test: end a lease', (tx) =>
    tx
      .update(metadata)
      .set({ leaseUntil: new Date(Date.now() - 1000) })
      .where(eq(metadata.storageKey, `assistant:${threadId}`)),
  );

const leaseOwner = async (threadId: string) => {
  const rows = await withSystem('test: read a lease', (tx) =>
    tx
      .select({ owner: metadata.leaseOwner })
      .from(metadata)
      .where(eq(metadata.storageKey, `assistant:${threadId}`)),
  );

  return rows[0]?.owner;
};

const IN_TIME = { timeout: 20_000, interval: 250 };

describe('AI agents on Cloudflare Workers', { timeout: 60_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, model, crash, cron, isUp } = useWorkers(t);

  const ask = async () =>
    (await owner().assistant.send({ model: 'kimi-k3', message: userMessage('Go') })).threadId;

  beforeAll(() => connectProvider(owner(), WORKER_MODEL_KEY));

  it('goes on with a reply a crash cut off, while its chat is open', async () => {
    let asked = 0;

    model().script(() => {
      asked += 1;

      return asked === 1 ? { text: LONG, delayMs: 100 } : { text: 'Resumed answer.' };
    });

    const threadId = await ask();

    await follow(owner(), threadId, (view) => liveText(view).includes('w9'));
    await crash();
    await leaseRunsOut(threadId);

    // The panel watches again each time the stream ends, as a browser does.
    const view = await vi.waitFor(
      () => follow(owner(), threadId, (seen) => textOf(seen).includes('Resumed answer.')),
      { timeout: 40_000, interval: 500 },
    );

    expect(textOf(view)).toBe('Resumed answer.');
  });

  it('goes on with one nobody watches in the background core, when the schedule finds it', async () => {
    let asked = 0;

    model().script(() => {
      asked += 1;

      return asked === 1 ? { text: LONG, delayMs: 100 } : { text: 'Found again.', delayMs: 300 };
    });

    const threadId = await ask();

    await follow(owner(), threadId, (view) => liveText(view).includes('w9'));
    await crash();
    await cron();
    await vi.waitFor(async () => expect(await isUp()).toBe(true), IN_TIME);
    // The new core looks as it starts, and leaves it: the dead one's lease isn't over.
    await sleep(3000);
    expect(asked).toBe(1);

    await leaseRunsOut(threadId);
    await queue().send('agents.recover', {});
    await vi.waitFor(() => expect(asked).toBe(2), IN_TIME);
    expect(await leaseOwner(threadId)).toContain('/background:');

    const view = await follow(owner(), threadId, (seen) => textOf(seen).includes('Found again.'));

    expect(textOf(view)).toBe('Found again.');
  });

  it('answers other calls while many replies stop at once', async () => {
    model().script(() => ({ text: LONG, delayMs: 100 }));

    const threads = await Promise.all(Array.from({ length: 8 }, ask));

    await sleep(1000);

    const stopped = Promise.all(threads.map((id) => owner().assistant.stopThread({ id })));

    expect((await owner().customers.list({})).data).toEqual([]);
    await stopped;
    await Promise.all(threads.map((id) => owner().assistant.removeThread({ id })));

    expect((await owner().assistant.threads({})).data.map(({ id }) => id)).not.toEqual(
      expect.arrayContaining([threads[0]]),
    );
  });
});
