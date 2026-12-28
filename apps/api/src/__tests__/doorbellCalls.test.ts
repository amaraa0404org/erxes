import { describe, expect, it } from 'vite-plus/test';
import { callsOf } from '~/worker/calls';

const started = () => {
  const seen = { events: 0, calls: 0 };

  const calls = callsOf(() => {
    seen.events += 1;
  });

  const call = async (signal = new AbortController().signal) => {
    await calls.take(signal);
    seen.calls += 1;
  };

  return { seen, calls, call, many: (length: number) => Array.from({ length }, () => call()) };
};

const settled = () => new Promise((resolve) => setTimeout(resolve));

/** Cloudflare lets one event make 32 calls: these are counted per event. */
describe('the calls of an object', () => {
  it('go out while the event has some left, and wait for the next one then', async () => {
    const { seen, calls, many } = started();

    expect(calls.renew()).toBe(false);

    const all = Promise.all(many(60));

    await settled();
    expect(seen).toEqual({ events: 1, calls: 24 });

    // 12 still wait: the event asks for the next one itself.
    expect(calls.renew()).toBe(true);
    await settled();
    expect(seen).toEqual({ events: 1, calls: 48 });

    expect(calls.renew()).toBe(false);
    await all;
    expect(seen).toEqual({ events: 1, calls: 60 });

    // What the last event has left is there for the next ones.
    await Promise.all(many(12));
    expect(seen).toEqual({ events: 1, calls: 72 });

    const last = many(1);

    expect(seen.events).toBe(2);
    calls.renew();
    await Promise.all(last);
  });

  it('ask for an event when none has begun', async () => {
    const { seen, calls, call } = started();
    const first = call();

    await settled();
    expect(seen).toEqual({ events: 1, calls: 0 });
    calls.renew();
    await first;
    expect(seen.calls).toBe(1);
  });

  it('leave their place when their job ends while they wait', async () => {
    const { seen, calls, call, many } = started();
    const ends = new AbortController();
    const ended = Promise.allSettled(Array.from({ length: 10 }, () => call(ends.signal)));
    const others = many(24);

    ends.abort();
    expect((await ended).map(({ status }) => status)).toEqual(Array(10).fill('rejected'));

    // One event has room for all others: none of the ten took a call.
    expect(calls.renew()).toBe(false);
    await Promise.all(others);
    expect(seen).toEqual({ events: 1, calls: 24 });

    await expect(call(ends.signal)).rejects.toThrow('aborted');
    expect(seen.calls).toBe(24);
  });

  it('are refused at once when the object ends, until it ticks again', async () => {
    const { seen, calls, call, many } = started();
    const waiting = Promise.allSettled(many(3));

    calls.stop();
    expect((await waiting).map(({ status }) => status)).toEqual(Array(3).fill('rejected'));
    await expect(call()).rejects.toThrow('another copy of this object runs instead');
    expect(seen).toEqual({ events: 1, calls: 0 });

    calls.renew();
    await call();
    expect(seen).toEqual({ events: 1, calls: 1 });
  });
});
