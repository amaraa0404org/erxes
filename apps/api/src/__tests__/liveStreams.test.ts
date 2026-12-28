import { LIVE_PING } from '@erxes/core-contract/liveSocket';
import type { Request as Asked, Response as Answer } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { Guest } from '~/modules/live/guests';
import { HEARTBEAT_MS, openStream } from '~/modules/live/openStream';
import type { LiveRoom } from '~/worker/live/rooms';
import { withStreams } from '~/worker/liveStreams';
import type { ServedApp } from '~/worker/serveApp';

const room = vi.hoisted(() => ({
  open: vi.fn<LiveRoom['open']>(async () => 'one'),
  fetch: vi.fn<LiveRoom['fetch']>(),
}));

vi.mock('cloudflare:workers', () => ({ env: { LIVE: { getByName: () => room } } }));

const GUEST: Guest = {
  kind: 'person',
  accountId: 'pat',
  emailHash: 'hash',
  sessionId: 'session',
  members: {},
};

/** Core's end of a room's WebSocket. */
const socketOf = () =>
  Object.assign(new EventTarget(), {
    readyState: WebSocket.OPEN,
    accept: vi.fn<() => void>(),
    send: vi.fn<(message: string) => void>(),
    close: vi.fn<(code: number) => void>(),
  });

/** Core, which lets anyone in. */
const app = withStreams(
  z.custom<ServedApp>().parse({
    fetch: async () => {
      const req = { headers: { authorization: 'Bearer' }, query: {} };
      const sent = { status: 200 };

      const res = {
        status: (status: number) => {
          sent.status = status;

          return res;
        },
        set: () => res,
        end: () => res,
      };

      await openStream(z.custom<Asked>().parse(req), z.custom<Answer>().parse(res), GUEST);

      return new Response(null, sent);
    },
  }),
);

const ask = (signal?: AbortSignal) =>
  app.fetch(new Request('https://erxes.test/core/v1/stream', { signal: signal ?? null }), {}, {});

/** Core's part of a stream, without the room's: workerd's own rooms can't be made to fail so. */
describe('a stream core reads from its room', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('is to be asked for again when the room goes away between its two answers', async () => {
    room.fetch.mockRejectedValueOnce(new Error('the room was reset'));
    expect((await ask()).status).toBe(503);
  });

  it('closes at once for a caller who has gone already', async () => {
    const socket = socketOf();

    room.fetch.mockResolvedValueOnce(z.custom<Response>().parse({ webSocket: socket }));

    const answer = await ask(AbortSignal.abort());

    expect(await answer.text()).toBe('');
    expect(socket.close).toHaveBeenCalledExactlyOnceWith(1000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pings its room until that one closes, and then ends', async () => {
    const socket = socketOf();

    room.fetch.mockResolvedValueOnce(z.custom<Response>().parse({ webSocket: socket }));

    const answer = await ask();

    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(socket.send).toHaveBeenCalledExactlyOnceWith(LIVE_PING);

    socket.readyState = WebSocket.CLOSED;
    vi.advanceTimersByTime(HEARTBEAT_MS);
    expect(await answer.text()).toContain(': ping');
    expect(socket.send).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
