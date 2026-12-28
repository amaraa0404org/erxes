import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { connectProvider, userTextOf } from './fakeModel';
import { HR_SECRET } from './plugin';
import { pluginApi } from './pluginApi';
import { useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

/** An answer that takes about 20 seconds to write. */
const LONG = Array.from({ length: 200 }, (_, index) => `w${index}`).join(' ');

const conversation = (name: string) => ({ key: 'helper', instance: 'bot', conversation: name });

/** An agent that answers while core is deployed anew: as without a deploy. */
describe('an answer during a deploy', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, owner, model, deploy } = useWorkers(t, { deploys: 5 });

  let hr: Awaited<ReturnType<typeof pluginApi>>;

  const agents = () => worker.client({ plugin: HR_SECRET, org: t.ids.org }).agents;

  /** What the plugin heard of a conversation, in order. */
  const told = (name: string) =>
    hr.received.flatMap(({ type, payload }) =>
      payload.conversation === name ? [[type, payload.answer]] : [],
    );

  /** The model writes a long answer to the first message and a short one to each after it. */
  const writeLongFirst = () => {
    const asked: string[] = [];

    model().script((request) => {
      asked.push(userTextOf(request));

      return asked.length === 1
        ? { text: LONG, delayMs: 100 }
        : { text: `Answer to: ${userTextOf(request)}` };
    });

    return asked;
  };

  /** As `writeLongFirst`, but a restart cuts the long answer off: the second time it is a short one. */
  const cutOffFirst = () => {
    const asked: string[] = [];

    model().script((request) => {
      const text = userTextOf(request);

      asked.push(text);

      return asked.length === 1 ? { text: LONG, delayMs: 100 } : { text: `Answer to: ${text}` };
    });

    return asked;
  };

  beforeAll(async () => {
    hr = await pluginApi(worker.url(''), 'hr');
    hr.answers.agentSetup = () => ({ instructions: 'You help customers.', keyId: null });
    await worker.client(await worker.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '3.0.0',
      scopes: ['agents:run'],
      api: { url: hr.url },
      agents: [{ key: 'helper', name: 'Helper', summary: 'Helps' }],
      subscriptions: ['core.plugin_agent.*'],
    });
    await connectProvider(owner(), WORKER_MODEL_KEY);
  });

  afterAll(() => hr.close());

  it('takes the next message, and the plugin hears each answer once', async () => {
    const asked = writeLongFirst();

    await agents().pluginSubmit({ ...conversation('two'), text: 'First' });
    await vi.waitFor(() => expect(asked).toHaveLength(1), { timeout: 15_000 });
    await deploy();
    await agents().pluginSubmit({ ...conversation('two'), text: 'Second' });

    await vi.waitFor(
      () =>
        expect(told('two')).toEqual([
          ['core.plugin_agent.finished', LONG],
          ['core.plugin_agent.finished', 'Answer to: Second'],
        ]),
      { timeout: 60_000, interval: 500 },
    );
    expect(asked).toEqual(['First', 'Second']);
  });

  it('reaches the plugin that waits for it, whoever writes in between', async () => {
    const asked = writeLongFirst();
    const waiting = agents().pluginAsk({ ...conversation('ask'), text: 'First' });

    await vi.waitFor(() => expect(asked).toHaveLength(1), { timeout: 15_000 });
    await deploy();

    const next = agents().pluginAsk({ ...conversation('ask'), text: 'Second' });

    expect((await waiting).answer).toBe(LONG);
    expect((await next).answer).toBe('Answer to: Second');
    expect(asked).toEqual(['First', 'Second']);
  });

  it('is written again when the deploy restarts its agent, and the plugin hears each once', async () => {
    const asked = cutOffFirst();

    await agents().pluginSubmit({ ...conversation('cut'), text: 'First' });
    await vi.waitFor(() => expect(asked).toHaveLength(1), { timeout: 15_000 });
    await sleep(1000);
    await deploy({ isAtOnce: true });
    await agents().pluginSubmit({ ...conversation('cut'), text: 'Second' });

    const answers = [
      ['core.plugin_agent.finished', 'Answer to: First'],
      ['core.plugin_agent.finished', 'Answer to: Second'],
    ];

    await vi.waitFor(() => expect(told('cut')).toEqual(answers), {
      timeout: 60_000,
      interval: 500,
    });
    // Nothing comes twice: neither the model nor the plugin hears of it again.
    await sleep(3000);
    expect(told('cut')).toEqual(answers);
    expect(asked).toEqual(['First', 'First', 'Second']);
  });

  it('reaches the plugin that waited as its agent restarted', async () => {
    const asked = cutOffFirst();
    const waiting = agents().pluginAsk({ ...conversation('cut-ask'), text: 'First' });

    await vi.waitFor(() => expect(asked).toHaveLength(1), { timeout: 15_000 });
    await sleep(1000);
    await deploy({ isAtOnce: true });

    expect((await waiting).answer).toBe('Answer to: First');
    expect(asked).toEqual(['First', 'First']);
  });
});
