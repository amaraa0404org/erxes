/**
 * Cloudflare lets one event of an object call other Workers 32 times, and counts what its background
 * work calls on its newest event. The rest are for what each tick asks of core.
 */
const CALLS_PER_EVENT = 24;

/** Why no call goes out any more. */
const ENDS = 'another copy of this object runs instead';

interface Waiter {
  go: () => void;
  refuse: (reason: Error) => void;
}

/**
 * Lets the calls of an object's background work through while the newest event has some left. Then
 * `nextEvent` asks for another event, as an alarm at once, and the calls after it wait for that
 * (`renew`).
 */
export const callsOf = (nextEvent: () => void) => {
  const waiting = new Set<Waiter>();
  let left = 0;
  let isAsked = false;
  let isStopped = false;

  const wait = async (signal: AbortSignal) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const waiter = { go: resolve, refuse: reject };

    const leave = () => {
      waiting.delete(waiter);
      reject(new Error('the job ended before its call went out'));
    };

    waiting.add(waiter);
    signal.addEventListener('abort', leave, { once: true });

    if (!isAsked) {
      isAsked = true;
      nextEvent();
    }

    try {
      await promise;
    } finally {
      signal.removeEventListener('abort', leave);
    }
  };

  return {
    /** Ends once one more call may go out; rejects once none will, or when `signal` aborts first. */
    take: async (signal: AbortSignal) => {
      signal.throwIfAborted();

      if (isStopped) throw new Error(ENDS);

      if (left > 0) left -= 1;
      else await wait(signal);

      // It may have ended just as its call was let through.
      signal.throwIfAborted();
    },
    /** Whether some wait for the next event. */
    isWaiting: () => waiting.size > 0,
    /** A new event began. Answers whether calls wait for one more, which the caller then asks for. */
    renew: () => {
      const next = [...waiting].slice(0, CALLS_PER_EVENT);

      isStopped = false;
      left = CALLS_PER_EVENT - next.length;

      for (const waiter of next) {
        waiting.delete(waiter);
        waiter.go();
      }

      isAsked = waiting.size > 0;

      return isAsked;
    },
    /** No event comes any more: refuses the calls that wait, and new ones, until `renew`. */
    stop: () => {
      const refused = [...waiting];

      isStopped = true;
      left = 0;
      waiting.clear();
      refused.forEach(({ refuse }) => refuse(new Error(ENDS)));
    },
  };
};

export type Calls = ReturnType<typeof callsOf>;
