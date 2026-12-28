import { env } from 'cloudflare:workers';
import { StreamMessage } from '@erxes/core-contract';
import { LIVE_PING, LIVE_PONG } from '@erxes/core-contract/liveSocket';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { logger } from '~/logger';
import { every } from '~/modules/live/every';
import {
  asEvent,
  askToJoin,
  EVENTS_BEGIN,
  HEARTBEAT_MS,
  type Join,
} from '~/modules/live/openStream';
import { roomOf, SOCKET_HEADER, type Ticket } from './live/rooms';
import { objectNamed } from './objects';
import type { ServedApp } from './serveApp';

const STREAMS = new Set(['/core/v1/stream', '/core/v1/personal/stream']);

/** Closes a room's WebSocket once nobody reads it. */
const DONE = 1000;

const log = logger.child({ component: 'live' });

const isStream = ({ method, url }: Request) =>
  method === 'GET' && STREAMS.has(new URL(url).pathname);

const isUpgrade = ({ headers }: Request) => headers.get('upgrade')?.toLowerCase() === 'websocket';

/** What a room answers; undefined when it can't. */
const answerOf = <T>(asked: Promise<T>) =>
  asked.catch((error: unknown) => {
    log.warn({ err: error }, 'a room could not take a stream: its browser polls');

    return undefined;
  });

/** Asks the guest's room (`Live`) for a WebSocket; undefined when it can't be served now. */
const enterRoom = async (ticket: Ticket) => {
  const room = objectNamed(env.LIVE, roomOf(ticket.guest), env.CORE_LOCATION);

  const id = await answerOf(room.open(ticket));

  if (id === null) throw fail('TOO_MANY_STREAMS', 'Too many open streams');

  if (!id) return undefined;

  const headers = { upgrade: 'websocket', [SOCKET_HEADER]: id };
  const answer = await answerOf(room.fetch(new Request('https://live', { headers })));

  return answer?.webSocket;
};

/** What a room tells on its WebSocket, as Server-Sent Events, until the caller has `gone`. */
const eventsOf = (socket: HeldWebSocket, gone: AbortSignal) => {
  const encoder = new TextEncoder();
  let endPings: (() => void) | null = null;

  /** Answers whether it had not ended before. */
  const isLast = () => {
    const hadPings = endPings !== null;

    endPings?.();
    endPings = null;
    gone.removeEventListener('abort', leave);

    return hadPings;
  };

  const leave = () => {
    if (isLast()) socket.close(DONE);
  };

  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      // Before core was done with the request.
      if (gone.aborted) {
        socket.accept();
        socket.close(DONE);
        controller.close();

        return;
      }

      const send = (text: string) => {
        if (!endPings) return;

        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          // Nobody can read it any more.
          leave();
        }
      };

      const end = () => {
        if (isLast()) controller.close();
      };

      // The room counts a browser that doesn't ping as gone; proxies close an idle stream.
      endPings = every(HEARTBEAT_MS, () => {
        if (socket.readyState !== WebSocket.OPEN) {
          end();

          return;
        }

        socket.send(LIVE_PING);
        send(': ping\n\n');
      });

      send(EVENTS_BEGIN.body);
      socket.addEventListener('message', (event) => {
        if (!(event instanceof MessageEvent) || event.data === LIVE_PONG) return;

        send(asEvent(StreamMessage.parse(JSON.parse(String(event.data)))));
      });
      socket.addEventListener('close', end);
      socket.addEventListener('error', end);
      // Cloudflare cancels the stream only when it next sends something.
      gone.addEventListener('abort', leave);
      socket.accept();
    },
    cancel: leave,
  });
};

/**
 * Opens live updates. The app says who asks and whether they may listen, as for any request, whose
 * database connections end with it; from then on their room serves them. Core has nothing open for
 * a WebSocket, and for Server-Sent Events only the way from the room to the caller.
 */
const openStream = async (
  app: ServedApp,
  request: Request,
  bindings: unknown,
  context: unknown,
) => {
  const room: { socket: HeldWebSocket | null } = { socket: null };

  const join: Join = async (guest, known, res) => {
    const { maxStreams, maxStreamsPerUser } = config.live;
    const limits = { room: maxStreams, guest: maxStreamsPerUser };

    room.socket = (await enterRoom({ guest, known, limits })) ?? null;

    if (room.socket) res.status(204).end();
    else res.status(503).set('Retry-After', '3').end();
  };

  const headers = new Headers(request.headers);

  headers.delete('upgrade');

  const asked = new Request(request.url, { headers });
  const answer = await askToJoin(join, () => app.fetch(asked, bindings, context));

  if (!room.socket) return answer;

  const told = new Headers(isUpgrade(request) ? {} : EVENTS_BEGIN.headers);

  // The session the request renewed.
  answer.headers.getSetCookie().forEach((cookie) => told.append('set-cookie', cookie));

  if (!isUpgrade(request))
    return new Response(eventsOf(room.socket, request.signal), { headers: told });

  const upgrade: UpgradeInit = { status: 101, webSocket: room.socket, headers: told };

  return new Response(null, upgrade);
};

/** The app, with live updates from their rooms. */
export const withStreams = (app: ServedApp): ServedApp => ({
  ...app,
  fetch: (request, bindings, context) =>
    isStream(request)
      ? openStream(app, request, bindings, context)
      : app.fetch(request, bindings, context),
});
