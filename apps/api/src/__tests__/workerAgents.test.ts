import { setTimeout as sleep } from 'node:timers/promises';
import { schema, withSystem } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { follow, liveText, textOf, userMessage } from './assistantChat';
import { coreOfOrg } from '~/worker/route';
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

describe('AI agents on Cloudflare Workers', { timeout: 60_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, model, crash } = useWorkers(t);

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
    await crash(coreOfOrg(t.ids.org));
    await leaseRunsOut(threadId);

    // The panel watches again each time the stream ends, as a browser does.
    const view = await vi.waitFor(
      () => follow(owner(), threadId, (seen) => textOf(seen).includes('Resumed answer.')),
      { timeout: 40_000, interval: 500 },
    );

    expect(textOf(view)).toBe('Resumed answer.');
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
