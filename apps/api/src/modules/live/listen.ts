import type { StreamMessage, StreamTopic, StreamTyping } from '@erxes/core-contract';
import { perHost } from '@erxes/core-db';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { logger } from '~/logger';
import { type LiveSignal, liveHub } from './hub';

const REVALIDATE_MS = 60_000;

/** Signals arriving close together go out as one message. */
const FLUSH_MS = 200;

/** More distinct topics than this in one flush: tell the browser to refetch everything. */
const MAX_TOPICS_PER_FLUSH = 100;

const log = logger.child({ component: 'live' });

const streams = perHost(() => new Map<string, number>());

/** What a stream tells its browser. */
export interface Listening {
  typing: (typing: StreamTyping) => void;
  /** These go out as one message every `FLUSH_MS`. */
  changed: (topic: StreamTopic) => void;
  resync: () => void;
}

export interface Listener {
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

/** The way to one browser: Server-Sent Events or a WebSocket. */
interface Output {
  say: (message: StreamMessage) => void;
  /** Ends it. The browser opens another one, unless it was told `bye`. */
  end: () => void;
}

/** A listener core let in: it counts as an open stream until it leaves. */
export interface Admitted {
  /** Tells `output` what the listener may hear, until it leaves. */
  start: (output: Output) => void;
  leave: () => void;
}

const countStream = (key: string) => {
  const openStreams = streams.get();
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
const batcher = (say: Output['say']) => {
  let resync = false;
  const topics = new Set<StreamTopic>();
  let timer: NodeJS.Timeout | null = null;

  const flush = () => {
    timer = null;

    if (resync || topics.size > MAX_TOPICS_PER_FLUSH) say({ event: 'resync' });
    else say({ event: 'changed', data: { topics: [...topics] } });

    resync = false;
    topics.clear();
  };

  const soon = () => {
    timer ??= setTimeout(flush, FLUSH_MS);
  };

  const tell: Listening = {
    // Typing goes out at once: it is stale by the next flush.
    typing: (data) => say({ event: 'typing', data }),
    changed: (topic) => {
      topics.add(topic);
      soon();
    },
    resync: () => {
      resync = true;
      soon();
    },
  };

  return {
    tell,
    stop: () => {
      if (timer) clearTimeout(timer);
    },
  };
};

const modeNow = () => (liveHub().connected ? 'live' : 'polling');

/** Subscribes the listener, and answers how to stop. */
const listen = (listener: Listener, { say, end }: Output, since: number) => {
  const hub = liveHub();
  const { tell, stop } = batcher(say);

  const onSignal = (signal: LiveSignal) => listener.onSignal(signal, tell);

  // What changed while it could not listen is unknown.
  const onState = () =>
    say({ event: 'hello', data: { mode: modeNow(), at: Date.now(), resync: hub.connected } });

  const onResync = () => say({ event: 'resync' });

  const missed = hub.recent.since(since);

  say({ event: 'hello', data: { mode: modeNow(), at: Date.now(), resync: missed === null } });
  // Who typed a moment ago has stopped, or says so again.
  missed?.filter(({ k }) => k !== 'typing').forEach(onSignal);

  // The server is shutting down or replaced: end the stream; the browser reconnects (to another).
  hub.on('closing', end);
  hub.on('moved', end);
  hub.on('signal', onSignal);
  hub.on('state', onState);
  hub.on('resync', onResync);

  const revalidate = async () => {
    try {
      const reason = await listener.endReason(tell);

      if (!reason) return;

      if (reason !== 'reconnect') say({ event: 'bye', data: { reason } });

      end();
    } catch (error) {
      log.warn({ err: error, listener: listener.key }, 'could not re-check who listens');
    }
  };

  const checks = setInterval(() => void revalidate(), REVALIDATE_MS);

  return () => {
    clearInterval(checks);
    stop();
    hub.off('closing', end);
    hub.off('moved', end);
    hub.off('signal', onSignal);
    hub.off('state', onState);
    hub.off('resync', onResync);
  };
};

/**
 * Lets a listener in, who hears what changed after `since` too. They hear only "this changed",
 * never data: the browser refetches through the normal API, so every permission check stays where
 * it is (`StreamMessage`).
 */
export const admit = (listener: Listener, since: number): Admitted => {
  const uncount = countStream(listener.key);
  let stop: (() => void) | null = null;
  let hasLeft = false;

  return {
    start: (output) => {
      if (!hasLeft) stop = listen(listener, output, since);
    },
    leave: () => {
      if (hasLeft) return;

      hasLeft = true;
      stop?.();
      uncount();
    },
  };
};
