import { setTimeout as sleep } from 'node:timers/promises';
import { schema, withSystem } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { follow, liveText, messagesOf, textOf, userMessage } from './assistantChat';
import { queue } from '~/modules/jobs/jobs';
import { useTestDatabase } from './db';
import { connectProvider } from './fakeModel';
import { useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

const LONG = Array.from({ length: 300 }, (_, index) => `w${index} `).join('');

const { agentDurableMetadata: metadata } = schema;

/** The minute a dead agent keeps its conversation, over. */
const leaseRunsOut = (threadId: string) =>
  withSystem('test: end a lease', (tx) =>
    tx
      .update(metadata)
      .set({ leaseUntil: new Date(Date.now() - 1000) })
      .where(eq(metadata.storageKey, `assistant:${threadId}`)),
  );

const IN_TIME = { timeout: 20_000, interval: 250 };

describe('AI agents on Cloudflare Workers', { timeout: 60_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, model, crash } = useWorkers(t);

  const ask = async () =>
    (await owner().assistant.send({ model: 'kimi-k3', message: userMessage('Go') })).threadId;

  /** The model is cut off in its first answer, and gives `text` the next time: how often it was asked. */
  const cutOff = async (text: string, losesAlarm: boolean) => {
    const asked = { times: 0 };

    model().script(() => {
      asked.times += 1;

      return asked.times === 1 ? { text: LONG, delayMs: 100 } : { text };
    });

    const threadId = await ask();

    await follow(owner(), threadId, (view) => liveText(view).includes('w9'));
    await crash({ losesAlarm });

    return { threadId, asked };
  };

  /**
   * Each question and each finished answer the conversation holds once it is answered so. What the
   * model had written of the first one may stay, as cut off.
   */
  const answered = async (threadId: string, text: string) => {
    // The panel watches again each time the stream ends, as a browser does.
    const view = await vi.waitFor(
      () => follow(owner(), threadId, (seen) => textOf(seen) === text),
      IN_TIME,
    );

    return messagesOf(view).flatMap((message) =>
      message.role === 'user' || (message.role === 'assistant' && message.stopReason === 'stop')
        ? [message.role]
        : [],
    );
  };

  beforeAll(() => connectProvider(owner(), WORKER_MODEL_KEY));

  it('go on by themselves with a reply a crash cut off, at their next tick', async () => {
    const { threadId, asked } = await cutOff('Resumed alone.', false);

    // Nobody watches, and its lease is not over: the object takes it from its own last copy.
    await vi.waitFor(() => expect(asked.times).toBe(2), { timeout: 40_000, interval: 250 });
    expect(await answered(threadId, 'Resumed alone.')).toEqual(['user', 'assistant']);
    expect(asked.times).toBe(2);
  });

  it('go on with it when its chat is open, also when nothing woke them', async () => {
    const { threadId, asked } = await cutOff('Resumed answer.', true);

    expect(await answered(threadId, 'Resumed answer.')).toEqual(['user', 'assistant']);
    expect(asked.times).toBe(2);
  });

  it('go on with one nobody watches when the schedule finds it', async () => {
    const { threadId, asked } = await cutOff('Found again.', true);

    // The sweep leaves it: for all it knows another server still runs it.
    await queue().send('agents.recover', {});
    await sleep(3000);
    expect(asked.times).toBe(1);

    await leaseRunsOut(threadId);
    await queue().send('agents.recover', {});
    await vi.waitFor(() => expect(asked.times).toBe(2), IN_TIME);
    expect(await answered(threadId, 'Found again.')).toEqual(['user', 'assistant']);
  });

  it('answer other calls while many replies stop at once', async () => {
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
