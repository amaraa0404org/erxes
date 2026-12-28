import type { StreamChanged, StreamTopic, StreamTyping } from '@erxes/core-contract';
import type { LIVE_MODES } from '@erxes/core-db/enums';
import type { Request, Response } from 'express';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { onWorkers } from '~/lib/platform';
import { serverState } from '~/lib/serverState';
import { type LiveSignal, liveHub } from './hub';

const HEARTBEAT_MS = 25_000;
const REVALIDATE_MS = 60_000;

/** Signals arriving close together go out as one message. */
const FLUSH_MS = 200;

/** More distinct topics than this in one flush: tell the browser to refetch everything. */
const MAX_TOPICS_PER_FLUSH = 100;

const streams = serverState(() => new Map<string, number>());

/** Whether a browser listens here. */
export const hasStreams = () => streams().size > 0;

/** The data of one stream message (`{}` for `resync`). */
type StreamData =
  | Record<string, never>
  | { mode: (typeof LIVE_MODES)[number] }
  | StreamChanged
  | StreamTyping;

/** What a stream tells its browser. */
export interface Listening {
  typing: (typing: StreamTyping) => void;
  /** These go out as one message every `FLUSH_MS`. */
  changed: (topic: StreamTopic) => void;
  resync: () => void;
  /** Ends the stream after a refetch of everything; the browser asks for a new one. */
  end: () => void;
}

interface Listener {
  /** Whose stream it is: one person or member may have `maxStreamsPerUser` open. */
  key: string;
  onSignal: (signal: LiveSignal, tell: Listening) => void;
  /**
   * Asked every minute, since a stream outlives requests: why it must end now, or null while it
   * may stay open. `reconnect`: the cookie it opened with has expired, but requests since may have
   * renewed it, so the browser reconnects with the cookie it has now and core checks that one.
   */
  endReason: (tell: Listening) => Promise<'reconnect' | 'session-ended' | 'member-inactive' | null>;
}

const countStream = (key: string) => {
  const openStreams = streams();
  const open = openStreams.get(key) ?? 0;

  if (open >= config.live.maxStreamsPerUser)
    throw fail('TOO_MANY_STREAMS', 'Too many open streams');

  openStreams.set(key, open + 1);

  return () => {
    const left = (openStreams.get(key) ?? 1) - 1;

    if (left > 0) openStreams.set(key, left);
    else openStreams.delete(key);
  };
};

/** Collects what changed and sends it as one message every `FLUSH_MS`. */
const batcher = (send: (event: string, data?: StreamData) => void, end: () => void) => {
  let resync = false;
  const topics = new Set<StreamTopic>();
  let timer: NodeJS.Timeout | null = null;

  const flush = () => {
    timer = null;

    if (resync || topics.size > MAX_TOPICS_PER_FLUSH) send('resync');
    else send('changed', { topics: [...topics] });

    resync = false;
    topics.clear();
  };

  const soon = () => {
    timer ??= setTimeout(flush, FLUSH_MS);
  };

  const tell: Listening = {
    // Typing goes out at once: it is stale by the next flush.
    typing: (typing) => send('typing', typing),
    changed: (topic) => {
      topics.add(topic);
      soon();
    },
    resync: () => {
      resync = true;
      soon();
    },
    end: () => {
      send('resync');
      end();
    },
  };

  return {
    tell,
    stop: () => {
      if (timer) clearTimeout(timer);
    },
  };
};

/**
 * Answers `req` with Server-Sent Events until the browser leaves or the listener may no longer
 * hear. They carry only "this changed" signals, never data: the browser refetches through the
 * normal API, so every permission check stays where it is.
 *
 * - `hello { mode }`: `live`, or `polling` while the server can't listen;
 * - `changed { topics }`: the `StreamTopic`s that changed;
 * - `typing { channelId, threadId, userId, at }`: a member or AI employee is writing in a chat
 *   conversation the member is in;
 * - `resync`: something may have been missed (reconnects, big bursts): refetch;
 * - `bye`: the session ended (signed out everywhere, member disabled); don't reconnect.
 */
export const openEvents = (req: Request, res: Response, listener: Listener) => {
  const closed = countStream(listener.key);

  // A Worker has no socket to set these on, and needs neither.
  if (!onWorkers) req.socket.setTimeout(0).setNoDelay(true);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // nginx and similar proxies must not buffer the stream.
    'X-Accel-Buffering': 'no',
  });

  const send = (event: string, data: StreamData = {}) =>
    void res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

  const { tell, stop } = batcher(send, () => void res.end());
  const onSignal = (signal: LiveSignal) => listener.onSignal(signal, tell);
  const onState = (connected: boolean) => send('hello', { mode: connected ? 'live' : 'polling' });
  const onResync = () => send('resync');
  // The server is shutting down or replaced: end the stream; the browser reconnects (to another).
  const onClosing = () => void res.end();

  // Reconnect after 3 s if the stream drops.
  res.write('retry: 3000\n\n');
  onState(liveHub().connected);

  liveHub().on('closing', onClosing);
  liveHub().on('moved', onClosing);
  liveHub().on('signal', onSignal);
  liveHub().on('state', onState);
  liveHub().on('resync', onResync);

  // Comments keep proxies and load balancers from closing an idle stream.
  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

  const revalidate = setInterval(() => {
    listener.endReason(tell).then(
      (reason) =>
        reason === 'reconnect'
          ? res.end()
          : reason && res.end(`event: bye\ndata: ${JSON.stringify({ reason })}\n\n`),
      (error: unknown) =>
        req.log.warn({ err: error }, 'live stream: could not re-check who listens'),
    );
  }, REVALIDATE_MS);

  res.on('close', () => {
    clearInterval(heartbeat);
    clearInterval(revalidate);
    stop();
    liveHub().off('closing', onClosing);
    liveHub().off('moved', onClosing);
    liveHub().off('signal', onSignal);
    liveHub().off('state', onState);
    liveHub().off('resync', onResync);
    closed();
  });
};
