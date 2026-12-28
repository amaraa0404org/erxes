import type { JobWithMetadata, PgBoss } from 'pg-boss';
import { describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { JobOutcome } from '~/modules/jobs/queues';
import { callsOf } from '~/worker/calls';
import { dispatcher } from '~/worker/doorbell/dispatch';

const Claimed = z.custom<JobWithMetadata<unknown>>();

const Boss = z.custom<PgBoss>();

/** A dispatcher on a queue that notes what is failed, and a claimed job on its last attempt. */
const started = (runJob: () => Promise<JobOutcome>) => {
  const fail = vi.fn<() => Promise<void>>(async () => {});
  const writeDataPoint = vi.fn<() => void>();
  const calls = callsOf(() => {});
  const ends = new AbortController();
  const listeners = { now: 0 };
  const { signal } = ends;

  vi.spyOn(signal, 'addEventListener').mockImplementation((...given) => {
    listeners.now += 1;
    AbortSignal.prototype.addEventListener.apply(signal, given);
  });
  vi.spyOn(signal, 'removeEventListener').mockImplementation((...given) => {
    listeners.now -= 1;
    AbortSignal.prototype.removeEventListener.apply(signal, given);
  });

  const run = dispatcher({
    bound: {
      JOBS: { version: async () => 'v1', queues: async () => [], runJob },
      FAILURES: { writeDataPoint },
    },
    boss: Boss.parse({ fail, getDb: () => ({ executeSql: async () => ({ rows: [] }) }) }),
    calls,
  });

  const job = Claimed.parse({
    id: 'job',
    data: { orgId: 'org' },
    retryCount: 2,
    retryLimit: 2,
    signal,
  });

  return { calls, ends, listeners, fail, writeDataPoint, answer: () => run('test.queue', job) };
};

const never = () => new Promise<never>(() => {});

/** How a claimed job ends for pg-boss, which fails one itself once its time is over. */
describe('a job the doorbell handed on', () => {
  it('ends as core’s Worker says, and leaves nothing on its signal', async () => {
    const t = started(async () => ({ id: 'job', status: 'completed' }));

    t.calls.renew();
    expect(await t.answer()).toEqual({ id: 'job', status: 'completed' });
    expect(t.listeners.now).toBe(0);
    expect(t.fail).not.toHaveBeenCalled();
  });

  it('is failed at once, and counted, when its Worker is lost', async () => {
    const t = started(() => Promise.reject(new Error('out of memory')));

    t.calls.renew();
    expect(await t.answer()).toMatchObject({
      status: 'failed',
      output: { message: 'out of memory' },
    });
    expect(t.fail).toHaveBeenCalledOnce();
    expect(t.writeDataPoint).toHaveBeenCalledOnce();
    expect(t.listeners.now).toBe(0);
  });

  it('is left to pg-boss when that ended it: no Worker was lost', async () => {
    const t = started(never);

    t.calls.renew();

    const running = t.answer();

    await vi.waitFor(() => expect(t.listeners.now).toBe(1));
    t.ends.abort();
    expect(await running).toMatchObject({ id: 'job', status: 'failed' });
    expect(t.fail).not.toHaveBeenCalled();
    expect(t.writeDataPoint).not.toHaveBeenCalled();
    expect(t.listeners.now).toBe(0);
  });

  it('is left to pg-boss when that ended it before its call went out', async () => {
    const runJob = vi.fn<() => Promise<never>>(never);
    const t = started(runJob);
    const waiting = t.answer();

    t.ends.abort();
    expect(await waiting).toMatchObject({ id: 'job', status: 'failed' });
    t.calls.renew();
    expect(runJob).not.toHaveBeenCalled();
    expect(t.fail).not.toHaveBeenCalled();
    expect(t.listeners.now).toBe(0);
  });

  it('is failed at once when the doorbell ends before its call went out', async () => {
    const t = started(never);
    const waiting = t.answer();

    t.calls.stop();
    expect(await waiting).toMatchObject({
      status: 'failed',
      output: { message: 'another copy of this object runs instead' },
    });
    expect(t.fail).toHaveBeenCalledOnce();
    expect(t.listeners.now).toBe(0);
  });
});
