import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { useAutomations } from './automations.fixture';
import { connections } from './connections';
import { useTestDatabase } from './db';
import { fakeDiscord } from './fakeDiscord';
import { openStream } from './liveStream';
import { useWorkers } from './workers';

const TOKEN = `${'a'.repeat(24)}.bbbbbb.${'c'.repeat(27)}`;

const SOON = { timeout: 30_000, interval: 250 };

/** Discord's connections in a Worker of their own (`erxes-discord`), in Cloudflare's own runtime. */
describe('Discord on Cloudflare Workers', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useAutomations();
  const started: { gateway?: Awaited<ReturnType<typeof fakeDiscord>> } = {};
  let automation = '';

  const gateway = () => {
    if (!started.gateway) throw new Error('the gateway has not started');

    return started.gateway;
  };

  beforeAll(async () => {
    const realFetch = globalThis.fetch;

    started.gateway = await fakeDiscord();
    vi.stubGlobal(
      'fetch',
      (input: string | URL | Request, init?: RequestInit) =>
        gateway().answer(input, init) ?? realFetch(input, init),
    );
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await started.gateway?.close();
  });

  const { worker, owner, discord, cron, doorbell } = useWorkers(t, {
    discordGateway: () => gateway().url,
  });

  /** As cron has it each minute. */
  const connects = () =>
    vi.waitFor(async () => {
      await cron();
      expect(await discord('health')).toMatchObject({ running: true, sessions: 1 });
      expect(gateway().connected()).toBe(1);
    }, SOON);

  /** No bot is connected, no connection to Postgres is open, and nothing but cron wakes it. */
  const holdsNothing = async () => {
    // `/health` keeps its answer for a few seconds.
    await vi.waitFor(
      async () => expect(await discord('health')).toMatchObject({ running: true, sessions: 0 }),
      SOON,
    );
    expect(gateway().connected()).toBe(0);
    expect(await discord('__next-alarm')).toBeNull();
    expect(await connections('erxes-discord')).toBe(0);
  };

  const heard = (count: number) =>
    vi.waitFor(async () => expect(await t.runsOf(automation)).toHaveLength(count), SOON);

  it('hands core what a bot hears, once something listens', async () => {
    await holdsNothing();

    const { id: connectionId } = await owner().integrations.connect({
      key: 'discord',
      name: 'Acme Discord',
      keys: { botToken: TOKEN },
    });

    automation = await t.active('Hears Discord', {
      trigger: { kind: 'app', app: 'discord', trigger: 'message_received', connectionId },
      steps: [{ id: 'wait', type: 'delay', amount: 1, unit: 'days' }],
    });
    await connects();
    await vi.waitFor(() => expect(gateway().tokens).toEqual([TOKEN]), SOON);

    // Discord may say it again: it is the same message.
    gateway().says('1001', 'Hello from Discord');
    gateway().says('1001', 'Hello from Discord');
    await heard(1);
    gateway().says('1002', 'Hello again');
    await heard(2);
    // It stays connected: Discord answers its heartbeats.
    await vi.waitFor(() => expect(gateway().beats()).toBeGreaterThan(1), SOON);
    expect(gateway().tokens).toEqual([TOKEN]);
    await vi.waitFor(async () => expect(await connections('erxes-discord')).toBe(0), SOON);
  });

  it('connects again after a crash, which nothing beside it notices', async () => {
    await vi.waitFor(async () => expect(await doorbell()).toMatchObject({ running: true }), SOON);

    const stream = await openStream(
      worker.url('/core/v1/stream'),
      worker.headers(await t.token(t.ids.member)),
    );

    expect((await stream.next('hello')).data).toMatchObject({ mode: 'live' });

    await discord('__crash');
    await vi.waitFor(() => expect(gateway().connected()).toBe(0), SOON);

    // Live updates go on.
    const { id } = await owner().customers.create({ firstName: 'During the crash' });

    await stream.hears(`timeline:customer:${id}`);
    expect(await doorbell()).toMatchObject({ running: true });

    await connects();
    await vi.waitFor(() => expect(gateway().tokens).toEqual([TOKEN, TOKEN]), SOON);
    gateway().says('1003', 'After the crash');
    // A job of the doorbell's starts the automation's run.
    await heard(3);
    expect(stream.events.map(({ event }) => event).filter((event) => event !== 'changed')).toEqual([
      'hello',
    ]);
    await stream.close();
  });

  it('holds nothing once nothing listens any more', async () => {
    await owner().automations.pause({ id: automation });
    await vi.waitFor(async () => {
      await cron();
      expect(gateway().connected()).toBe(0);
    }, SOON);
    await holdsNothing();
  });
});
