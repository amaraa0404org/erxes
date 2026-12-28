import { setTimeout as sleep } from 'node:timers/promises';
import { repeatWhile } from './sequence';

/**
 * How long a job holds its place at most. Longer than nearly all take: a Worker's request that is
 * cut off never gives its place back.
 */
const PLACE_MS = 15 * 60_000;

/** How often one that waits looks for a place, and how long after its last look it counts as gone. */
const LOOK_MS = 20;

const GONE_MS = 5000;

/**
 * Lets `atOnce` jobs run and `waiting` more wait their turn. The compute runner uses it too. Those
 * that wait look for a place themselves: a Worker's request can't wake another one.
 */
export const workerGate = (atOnce: number, waiting: number) => {
  /** Until when each job that runs holds its place. */
  let places: number[] = [];
  let queue: { seen: number }[] = [];

  /** Forgets those that were cut off. */
  const forgetGone = () => {
    const now = Date.now();

    places = places.filter((until) => until > now);
    queue = queue.filter(({ seen }) => now - seen < GONE_MS);
  };

  const hasPlace = () => {
    forgetGone();

    return places.length < atOnce;
  };

  const take = () => {
    places.push(Date.now() + PLACE_MS);

    return 'granted' as const;
  };

  const acquire = async (signal: AbortSignal) => {
    if (signal.aborted) return 'timed-out' as const;

    if (hasPlace() && !queue.length) return take();

    if (queue.length >= waiting + atOnce - places.length) return 'full' as const;

    const turn = { seen: Date.now() };

    queue.push(turn);

    await repeatWhile(Infinity, async () => {
      await sleep(LOOK_MS, undefined, { signal }).catch(() => undefined);
      turn.seen = Date.now();

      return !signal.aborted && !(hasPlace() && queue[0] === turn);
    });

    queue = queue.filter((other) => other !== turn);

    return signal.aborted ? ('timed-out' as const) : take();
  };

  const release = () => {
    places.shift();
  };

  /** Whether nothing runs or waits, so that the gate may be dropped. */
  const isIdle = () => {
    forgetGone();

    return !places.length && !queue.length;
  };

  return { acquire, release, isIdle };
};
