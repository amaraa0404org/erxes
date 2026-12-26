import { StreamMessage } from '@erxes/core-contract';
import { EventSourceParserStream } from 'eventsource-parser/stream';
import { vi } from 'vite-plus/test';
import { WebSocket } from 'ws';
import { liveHub } from '~/modules/live/hub';
import { testDatabaseUrl } from './db';

/** Listens on the throwaway database (Supabase: the session pooler on 5432). */
export const startLive = async () => {
  const url = new URL(testDatabaseUrl());

  if (url.port === '6543') url.port = '5432';

  liveHub().start({ url: url.toString() });
  await vi.waitFor(
    () => {
      if (!liveHub().connected) throw new Error('the live hub has not connected');
    },
    { timeout: 10_000, interval: 100 },
  );
};

export const heard = (events: StreamMessage[]): string[] =>
  events.flatMap((message) => (message.event === 'changed' ? message.data.topics : []));

/** Two minutes on the clock, and the stream's once-a-minute check runs. */
export const aMinuteLater = () => {
  vi.setSystemTime(Date.now() + 2 * 60_000);

  return vi.advanceTimersByTimeAsync(60_000);
};

type EventOf<T extends StreamMessage['event']> = Extract<StreamMessage, { event: T }>;

export const of = <T extends StreamMessage['event']>(events: StreamMessage[], type: T) =>
  events.filter((message): message is EventOf<T> => message.event === type);

const waits = (events: StreamMessage[]) => ({
  events,
  /** The first event of this type, once it comes. */
  next: <T extends StreamMessage['event']>(
    type: T,
    match: (message: EventOf<T>) => boolean = () => true,
  ) =>
    vi.waitFor(() => {
      const found = of(events, type).find(match);

      if (!found) throw new Error(`no ${type} event yet`);

      return found;
    }),
  hears: (topic: string) =>
    vi.waitFor(() => {
      if (!heard(events).includes(topic)) throw new Error(`${topic} has not changed yet`);
    }),
});

/** Opens live updates as a browser does, over a WebSocket: 101 when core lets it in. */
export const openStream = async (url: string, headers: Record<string, string>) => {
  const socket = new WebSocket(url.replace('http', 'ws'), { headers });
  const events: StreamMessage[] = [];

  const ended = new Promise<{ code: number; reason: string }>((resolve) =>
    socket.on('close', (code, reason) => resolve({ code, reason: reason.toString() })),
  );

  socket.on('message', (data: Buffer) => {
    events.push(StreamMessage.parse(JSON.parse(data.toString())));
  });

  const status = await new Promise<number>((resolve, reject) => {
    socket.on('open', () => resolve(101));
    socket.on('unexpected-response', (_request, response) => {
      resolve(response.statusCode ?? 0);
      socket.terminate();
    });
    socket.on('error', reject);
  });

  return {
    status,
    ...waits(events),
    /** The code core closes it with, and why. */
    ended,
    close: async () => {
      socket.close();
      await ended;
    },
  };
};

/** The same as Server-Sent Events, for apps that chat as a member. */
export const openEvents = async (url: string, headers: Record<string, string>) => {
  const controller = new AbortController();
  const response = await fetch(url, { headers, signal: controller.signal });
  const events: StreamMessage[] = [];

  if (!response.body) throw new Error('the stream has no body');

  const reading = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
    .pipeTo(
      new WritableStream({
        write: ({ event, data }) => {
          const told: unknown = JSON.parse(data);

          events.push(StreamMessage.parse({ event, data: told }));
        },
      }),
    )
    .catch((error: unknown) => {
      if (!controller.signal.aborted) throw error;
    });

  return {
    status: response.status,
    type: response.headers.get('content-type'),
    ...waits(events),
    close: async () => {
      controller.abort();
      await reading;
    },
  };
};
