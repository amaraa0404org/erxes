import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { keptFor } from '~/lib/kept';
import { workerGate } from '~/lib/workers';

const never = () => new Promise<string>(() => undefined);

/** What requests share: only what a read ended with. */
describe('a value kept for the next request', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is not waited for by a request beside the one that reads it', async () => {
    const answers = keptFor<string>(60_000);

    // The first request is cut off: on Workers what it began never ends.
    void answers.read('plan', never);

    await expect(answers.read('plan', () => Promise.resolve('pro'))).resolves.toBe('pro');
    await expect(answers.read('plan', never)).resolves.toBe('pro');
  });

  it('is never a failure: the next request reads again', async () => {
    const answers = keptFor<string>(60_000);

    const [failed, beside] = await Promise.allSettled([
      answers.read('plan', () => Promise.reject(new Error('the first request failed'))),
      answers.read('plan', () => Promise.resolve('pro')),
    ]);

    expect(failed.status).toBe('rejected');
    expect(beside).toEqual({ status: 'fulfilled', value: 'pro' });
  });

  it('is read again once its time is over', async () => {
    const answers = keptFor<string>(60_000);

    await answers.read('plan', () => Promise.resolve('free'));
    vi.advanceTimersByTime(59_000);
    expect(await answers.read('plan', () => Promise.resolve('pro'))).toBe('free');
    vi.advanceTimersByTime(1000);
    expect(await answers.read('plan', () => Promise.resolve('pro'))).toBe('pro');
  });

  it('is not one that was forgotten while it was read', async () => {
    const answers = keptFor<string>(60_000);
    const reading = Promise.withResolvers<string>();
    const old = answers.read('plan', () => reading.promise);

    answers.clear();
    reading.resolve('before the change');

    expect(await old).toBe('before the change');
    expect(await answers.read('plan', () => Promise.resolve('after it'))).toBe('after it');
  });
});

/** A gate for one organisation is dropped once it is idle. */
describe('a gate', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const { signal } = new AbortController();

  it('is idle once nothing runs in it or waits', async () => {
    const gate = workerGate(1, 1);

    expect(gate.isIdle()).toBe(true);
    await gate.acquire(signal);
    expect(gate.isIdle()).toBe(false);

    const waits = gate.acquire(signal);

    gate.release();
    expect(gate.isIdle()).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    await expect(waits).resolves.toBe('granted');
    expect(gate.isIdle()).toBe(false);
    gate.release();
    expect(gate.isIdle()).toBe(true);
  });

  it('is idle again some time after what ran in it was cut off', async () => {
    const gate = workerGate(1, 0);

    await gate.acquire(signal);
    vi.advanceTimersByTime(16 * 60_000);
    expect(gate.isIdle()).toBe(true);
  });
});
