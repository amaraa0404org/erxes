import { config } from '~/config';
import { fail } from '~/http/errors';
import { inOrder, partsOf } from '~/lib/sequence';
import { serverState } from '~/lib/serverState';
import { logger } from '~/logger';
import { every } from './every';
import { type Guest, hear, keyOf } from './guests';
import { serverHub } from './hub';
import type { Known } from './recent';
import { recheck } from './recheck';
import type { LiveSignal } from './signals';
import { type Heard, type Output, RECHECKED_AT_ONCE, Stream } from './stream';

const RECHECK_MS = 60_000;

const log = logger.child({ component: 'live' });

const heardHere = (): Heard => {
  const { connected, run } = serverHub();

  return { mode: connected ? 'live' : 'polling', at: Date.now(), run };
};

/** Serves the streams this server holds: one ear and one clock for all of them. */
const openStreams = serverState(() => {
  const hub = serverHub();
  const open = new Set<Stream>();
  /** How many each guest has open. */
  const counts = new Map<string, number>();
  let endChecks: (() => void) | null = null;
  let isChecking = false;

  const checkSome = async (streams: Stream[]) => {
    try {
      const checked = await recheck(streams.map(({ guest }) => guest));

      streams.forEach((stream, index) => {
        if (open.has(stream)) stream.learn(checked[index] ?? {});
      });
    } catch (error) {
      log.warn({ err: error, streams: streams.length }, 'could not re-check who listens');
    }
  };

  const onSignal = (signal: LiveSignal) =>
    [...open].forEach((stream) => {
      if (hear(stream.guest, signal, stream))
        void checkSome([stream]).then(() => stream.changed('workspaces'));
    });

  const onState = () => open.forEach((stream) => stream.beginAgain(heardHere()));

  // The server is shutting down: the browsers reconnect to another.
  const endAll = () => [...open].forEach((stream) => stream.end());

  const checkAll = async () => {
    // The last round still goes on: the database is slow, and more questions wouldn't help it.
    if (isChecking) return;

    isChecking = true;
    await inOrder(partsOf([...open], RECHECKED_AT_ONCE), checkSome);
    isChecking = false;
  };

  const watch = () => {
    hub.on('closing', endAll);
    hub.on('signal', onSignal);
    hub.on('state', onState);
    endChecks = every(RECHECK_MS, () => void checkAll());
  };

  const unwatch = () => {
    hub.off('closing', endAll);
    hub.off('signal', onSignal);
    hub.off('state', onState);
    endChecks?.();
    endChecks = null;
  };

  const refuseMore = (key: string) => {
    const theirs = counts.get(key) ?? 0;
    const all = [...counts.values()].reduce((sum, count) => sum + count, 0);

    if (all >= config.live.maxStreams || theirs >= config.live.maxStreamsPerUser)
      throw fail('TOO_MANY_STREAMS', 'Too many open streams');
  };

  return {
    count: (key: string) => {
      refuseMore(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);

      return () => {
        const left = (counts.get(key) ?? 1) - 1;

        if (left > 0) counts.set(key, left);
        else counts.delete(key);
      };
    },
    add: (stream: Stream, { since, run }: Known) => {
      if (open.size === 0) watch();

      open.add(stream);
      // One that stopped may have told nothing long before the browser noticed.
      stream.begin(heardHere(), run === null || run === hub.run ? hub.recent.since(since) : null);
    },
    remove: (stream: Stream) => {
      stream.leave();

      if (open.delete(stream) && open.size === 0) unwatch();
    },
  };
});

/** A guest core let in: they count as an open stream until they leave. */
export interface Admitted {
  /** Tells `output` what the guest may hear, until they leave. */
  start: (output: Output) => void;
  leave: () => void;
}

/**
 * Lets a guest in, who hears what changed since what they `known` too. They hear only "this
 * changed", never data: the browser refetches through the normal API, so every permission check
 * stays where it is (`StreamMessage`).
 */
export const admit = (guest: Guest, known: Known): Admitted => {
  const { count, add, remove } = openStreams();
  const uncount = count(keyOf(guest));
  let stream: Stream | null = null;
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

      stream = new Stream(guest, {
        say,
        // Their place is free at once: not every connection says that it closed.
        end: () => {
          end();
          leave();
        },
      });
      add(stream, known);
    },
    leave,
  };
};
