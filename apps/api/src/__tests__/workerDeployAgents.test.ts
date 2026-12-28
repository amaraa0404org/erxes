import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { connectProvider, userTextOf } from './fakeModel';
import { openStream } from './liveStream';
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
  const { worker, owner, model, deploy } = useWorkers(t, { deploys: 3 });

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

  /** Deploys, and waits until the new deploy's background core runs. */
  const deployed = async () => {
    const at = await deploy();

    await vi.waitFor(
      async () => {
        const stream = await openStream(
          worker.url('/core/v1/stream'),
          worker.headers(await t.token()),
        );

        await stream.close();
        expect(stream.deploy).toBe(at);
      },
      { timeout: 15_000, interval: 300 },
    );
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
    await deployed();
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
    await deployed();

    const next = agents().pluginAsk({ ...conversation('ask'), text: 'Second' });

    expect((await waiting).answer).toBe(LONG);
    expect((await next).answer).toBe('Answer to: Second');
    expect(asked).toEqual(['First', 'Second']);
  });
});
