import type { DurableObjectState } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { ListeningTarget } from '~/modules/integrations/discordSessions';
import type { DiscordEnv } from '~/worker/discord/bindings';
import { Discord } from '~/worker/discord/discord';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(protected readonly ctx: unknown) {}
  },
}));

const TARGET: ListeningTarget = { orgId: 'acme', subscriptionId: 'one', token: 'a-token' };

/** Longer than a copy that got no tick counts as the one that runs. */
const REPLACED_MS = 80_000;

/** The bots' ends of their connections. */
const sockets: EventTarget[] = [];

class Socket extends EventTarget {
  static readonly OPEN = 1;
  readonly readyState = 1;

  constructor() {
    super();
    sockets.push(this);
  }

  send() {}

  close() {}
}

/** The object alone, with an alarm that rings when the test has it ring. */
const connecting = () => {
  const alarm: { at: number | null } = { at: null };
  const loadTargets = vi.fn<() => Promise<ListeningTarget[]>>(async () => [TARGET]);
  const publish = vi.fn<() => Promise<void>>(async () => {});

  const ctx = z.custom<DurableObjectState>().parse({
    storage: {
      getAlarm: async () => alarm.at,
      setAlarm: async (at: number) => {
        alarm.at = at;
      },
      deleteAlarm: async () => {
        alarm.at = null;
      },
    },
  });

  const object = new Discord(ctx, z.custom<DiscordEnv>().parse({ CORE: { loadTargets, publish } }));

  return {
    alarm,
    loadTargets,
    publish,
    object,
    ring: async () => {
      alarm.at = null;
      await object.alarm();
      await vi.advanceTimersByTimeAsync(0);
    },
  };
};

/** The object of `erxes-discord` alone, on a clock of the test's. */
describe('the object that keeps Discord’s connections', () => {
  beforeEach(() => {
    sockets.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', Socket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(['answers', 'fails'])(
    'leaves the alarm to the copy that replaced it while core was asked, and core %s',
    async (how) => {
      const { alarm, loadTargets, object } = connecting();
      const { promise, resolve, reject } = Promise.withResolvers<ListeningTarget[]>();

      loadTargets.mockReturnValue(promise);

      const woken = object.wake();

      await vi.advanceTimersByTimeAsync(REPLACED_MS);
      // Set by the other copy.
      alarm.at = 1;

      if (how === 'answers') resolve([TARGET]);
      else reject(new Error('core is away'));

      await woken;
      expect(alarm.at).toBe(1);
      expect(sockets).toHaveLength(0);
    },
  );

  it('hands over what still waits after its last bot stopped listening', async () => {
    const { alarm, loadTargets, publish, object, ring } = connecting();

    await object.wake();
    expect(sockets).toHaveLength(1);
    await ring();

    for (let id = 0; id < 60; id += 1)
      sockets[0]?.dispatchEvent(
        new MessageEvent('message', {
          data: JSON.stringify({
            op: 0,
            s: id,
            t: 'MESSAGE_CREATE',
            d: {
              id: String(id),
              channel_id: '5',
              content: 'Hi',
              author: { id: '4', username: 'd' },
            },
          }),
        }),
      );

    await vi.advanceTimersByTimeAsync(0);
    // As many as Cloudflare lets one event call.
    expect(publish).toHaveBeenCalledTimes(24);

    loadTargets.mockResolvedValue([]);
    await ring();
    expect(publish).toHaveBeenCalledTimes(48);
    expect(alarm.at).not.toBeNull();
    await ring();
    expect(publish).toHaveBeenCalledTimes(60);
    expect(alarm.at).toBeNull();
  });
});
