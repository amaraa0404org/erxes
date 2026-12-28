import type { LiveSignal } from '~/modules/live/signals';
import { log } from './log';

/** Signals of one moment go to a room in one call. */
const GATHER_MS = 10;

/** More than this for one room at once: its browsers are told to refetch everything. */
export const MAX_AT_ONCE = 1000;

/** When a room that could not be told is tried again: after 1 s, 2 s, 4 s … up to 30 s. */
const RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

/** What a room is to be told: these, or, null, that it may have missed some and begins again. */
export type Told = LiveSignal[] | null;

interface Queue {
  told: Told;
  isSending: boolean;
  failures: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** What waits for each room. `tell` tells one, a call at a time; it is tried again when it throws. */
export const roomQueues = (tell: (name: string, told: Told) => Promise<void>) => {
  const queues = new Map<string, Queue>();
  /** When a room that could not be told was told again: kept when it empties, as its browsers return. */
  const recovered = new Map<string, number>();

  const send = async (name: string, queue: Queue) => {
    const { told } = queue;

    queue.isSending = true;
    queue.told = [];

    try {
      await tell(name, told);

      // The doorbell ended meanwhile.
      if (queues.get(name) !== queue) return;

      if (queue.failures > 0) recovered.set(name, Date.now());

      queue.failures = 0;
    } catch (error) {
      if (queues.get(name) !== queue) return;

      queue.failures += 1;
      queue.told = null;
      log.warn({ room: name, failures: queue.failures, err: error }, 'a room could not be told');
    }

    queue.isSending = false;

    if (queue.told?.length === 0) queues.delete(name);
    else sendSoon(name, queue);
  };

  const sendSoon = (name: string, queue: Queue) => {
    if (queue.isSending) return;

    const wait =
      queue.failures > 0 ? Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** (queue.failures - 1)) : GATHER_MS;

    queue.timer ??= setTimeout(() => {
      queue.timer = null;
      void send(name, queue);
    }, wait);
  };

  const queueOf = (name: string) => {
    const queue = queues.get(name) ?? { told: [], isSending: false, failures: 0, timer: null };

    queues.set(name, queue);

    return queue;
  };

  return {
    add: (name: string, signal: LiveSignal) => {
      const queue = queueOf(name);

      if (queue.told && queue.told.length < MAX_AT_ONCE) queue.told.push(signal);
      else queue.told = null;

      sendSoon(name, queue);
    },
    beginAgain: (name: string) => {
      const queue = queueOf(name);

      queue.told = null;
      sendSoon(name, queue);
    },
    /** Until when the room may have missed something without knowing it: for ever, while it can't be told. */
    behindUntil: (name: string) =>
      queues.get(name)?.failures ? Infinity : (recovered.get(name) ?? 0),
    clear: () => {
      for (const { timer } of queues.values()) if (timer) clearTimeout(timer);

      queues.clear();
      recovered.clear();
    },
  };
};
