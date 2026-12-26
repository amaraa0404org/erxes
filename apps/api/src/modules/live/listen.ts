import { perHost } from '@erxes/core-db';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { inOrder } from '~/lib/sequence';
import { logger } from '~/logger';
import { type LiveSignal, liveHub } from './hub';
import { type Listener, type Output, Stream } from './stream';

const RECHECK_MS = 60_000;

/** Listeners asked about in one go. */
const RECHECKED_AT_ONCE = 500;

/**
 * How many streams of a kind a replaced server ends at once, and how soon the next. A server lets in
 * about 250 a second: the rest hears the replaced one meanwhile.
 */
const MOVED_AT_ONCE = 10;
const MOVE_MS = 100;

const log = logger.child({ component: 'live' });

/** The open streams of this server, all of them and by whose they are. */
const counts = perHost(() => ({ all: 0, by: new Map<string, number>() }));

/**
 * Why a stream must end. `reconnect`: the cookie it opened with has expired, but requests since may
 * have renewed it, so the browser reconnects with the cookie it has now and core checks that one.
 */
export type EndReason = 'reconnect' | 'session-ended' | 'member-inactive';

/**
 * Asked every minute, since a stream outlives requests: which of these must end now, and why. It
 * asks about all of them together, so many streams cost few questions.
 */
type Recheck<T extends Listener> = (streams: Stream<T>[]) => Promise<Map<Stream<T>, EndReason>>;

/** What the browser knows: all there was until `since`, by a server's clock. */
export interface Known {
  since: number;
  /** The server that told it, and may have stopped since; null when it has all that one had. */
  run: string | null;
}

/** A listener core let in: it counts as an open stream until it leaves. */
export interface Admitted {
  /** Tells `output` what the listener may hear, until it leaves. */
  start: (output: Output) => void;
  leave: () => void;
}

/** Whether this server holds as many streams as it can: browsers poll meanwhile. */
export const isFull = () => counts.get().all >= config.live.maxStreams;

const countStream = (key: string) => {
  const open = counts.get();
  const theirs = open.by.get(key) ?? 0;

  if (isFull() || theirs >= config.live.maxStreamsPerUser)
    throw fail('TOO_MANY_STREAMS', 'Too many open streams');

  open.all += 1;
  open.by.set(key, theirs + 1);

  return () => {
    const left = (open.by.get(key) ?? 1) - 1;

    open.all -= 1;

    if (left > 0) open.by.set(key, left);
    else open.by.delete(key);
  };
};

const greet = <T extends Listener>({ output, run }: Stream<T>, resync: boolean) =>
  output.say({
    event: 'hello',
    data: { mode: liveHub().connected ? 'live' : 'polling', at: Date.now(), run, resync },
  });

/** Serves the open streams of one kind: one ear and one clock for all of them. */
const serveStreams = <T extends Listener>(recheck: Recheck<T>) => {
  const hub = liveHub();
  const open = new Set<Stream<T>>();
  let checks: NodeJS.Timeout | null = null;
  let isChecking = false;
  let moves: NodeJS.Timeout | null = null;

  const onSignal = (signal: LiveSignal) =>
    open.forEach((stream) => stream.listener.onSignal(signal, stream));

  // What changed while it could not listen is unknown.
  const onState = () => open.forEach((stream) => greet(stream, hub.connected));

  const onResync = () => open.forEach(({ output }) => output.say({ event: 'resync' }));

  // The server is shutting down: the browsers reconnect to another.
  const endAll = () => [...open].forEach((stream) => stream.end());

  /** Newer servers took over: they get the browsers bit by bit. */
  const moveOn = () => {
    if (moves) clearTimeout(moves);

    moves = null;

    if (!hub.isReplaced) return;

    moves = setTimeout(moveOn, MOVE_MS);
    [...open].slice(0, MOVED_AT_ONCE).forEach((stream) => stream.end());
  };

  const checkSome = async (streams: Stream<T>[]) => {
    try {
      for (const [stream, reason] of await recheck(streams)) {
        if (!open.has(stream)) continue;

        if (reason !== 'reconnect') stream.output.say({ event: 'bye', data: { reason } });

        stream.output.end();
      }
    } catch (error) {
      log.warn({ err: error, streams: streams.length }, 'could not re-check who listens');
    }
  };

  const checkAll = async () => {
    // The last round still goes on: the database is slow, and more questions wouldn't help it.
    if (isChecking) return;

    isChecking = true;

    const all = [...open];
    const rounds = Array.from({ length: Math.ceil(all.length / RECHECKED_AT_ONCE) });

    await inOrder(rounds, (_, round) =>
      checkSome(all.slice(round * RECHECKED_AT_ONCE, (round + 1) * RECHECKED_AT_ONCE)),
    );
    isChecking = false;
  };

  const watch = () => {
    hub.on('closing', endAll);
    hub.on('moved', moveOn);
    hub.on('signal', onSignal);
    hub.on('state', onState);
    hub.on('resync', onResync);
    checks = setInterval(() => void checkAll(), RECHECK_MS);
  };

  const unwatch = () => {
    hub.off('closing', endAll);
    hub.off('moved', moveOn);
    hub.off('signal', onSignal);
    hub.off('state', onState);
    hub.off('resync', onResync);

    if (checks) clearInterval(checks);

    if (moves) clearTimeout(moves);

    checks = null;
    moves = null;
  };

  return {
    add: (stream: Stream<T>, { since, run }: Known) => {
      // Let in just before newer servers took over: it would keep this one running.
      if (hub.isReplaced) {
        stream.end();

        return;
      }

      if (open.size === 0) watch();

      open.add(stream);

      // One that stopped may have told nothing long before the browser noticed.
      const missed = run === null || run === stream.run ? hub.recent.since(since) : null;

      // Who typed a moment ago has stopped, or says so again.
      missed
        ?.filter(({ k }) => k !== 'typing')
        .forEach((signal) => stream.listener.onSignal(signal, stream, true));
      // The browser counts from `hello` on: it must have heard these by then.
      stream.sayNow();
      greet(stream, missed === null);
    },
    remove: (stream: Stream<T>) => {
      stream.leave();

      if (open.delete(stream) && open.size === 0) unwatch();
    },
  };
};

/** The streams of one kind of listener. */
export interface Streams<T extends Listener> {
  /**
   * Lets a listener in, who hears what changed since what they `known` too, from the server `run`.
   * They hear only "this changed", never data: the browser refetches through the normal API, so
   * every permission check stays where it is (`StreamMessage`).
   */
  admit: (listener: T, known: Known, run: string) => Admitted;
}

export const streamsOf = <T extends Listener>(recheck: Recheck<T>): Streams<T> => {
  const served = perHost(() => serveStreams(recheck));

  return {
    admit: (listener, known, run) => {
      const uncount = countStream(listener.key);
      const { add, remove } = served.get();
      let stream: Stream<T> | null = null;
      let hasLeft = false;

      const leave = () => {
        if (hasLeft) return;

        hasLeft = true;

        if (stream) remove(stream);

        uncount();
      };

      return {
        start: ({ say, end }) => {
          if (hasLeft) return;

          const output = {
            say,
            // Its place is free at once: not every connection says that it closed.
            end: () => {
              end();
              leave();
            },
          };

          stream = new Stream(listener, output, run);
          add(stream, known);
        },
        leave,
      };
    },
  };
};
