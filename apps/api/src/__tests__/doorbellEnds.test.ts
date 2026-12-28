import type { DurableObjectState } from 'cloudflare:workers';
import type { JobWithMetadata, PgBoss } from 'pg-boss';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { JobOutcome, QueueSpec } from '~/modules/jobs/queues';
import type { DoorbellEnv } from '~/worker/doorbell/bindings';
import { Doorbell } from '~/worker/doorbell/doorbell';
import { TICK_MS } from '~/worker/tick';

/** Longer than a doorbell without ticks waits before it ends. */
const REPLACED_MS = 3 * TICK_MS;

type Work = (jobs: JobWithMetadata<unknown>[]) => Promise<JobOutcome[]>;

/** The queue, as far as the doorbell uses it, and what became of it. */
const queue = vi.hoisted(() => ({
  boss: {
    start: vi.fn<() => Promise<void>>(async () => {}),
    stop: vi.fn<() => Promise<void>>(async () => {}),
    fail: vi.fn<() => Promise<void>>(async () => {}),
    work: vi.fn<(...given: unknown[]) => void>(),
    offWork: vi.fn<() => Promise<void>>(async () => {}),
    createQueue: vi.fn<() => Promise<void>>(async () => {}),
    updateQueue: vi.fn<() => Promise<void>>(async () => {}),
    getSchedules: vi.fn<() => Promise<unknown[]>>(async () => []),
    getDb: () => ({ executeSql: async () => ({ rows: [] }) }),
  },
  live: { close: vi.fn<() => Promise<void>>(async () => {}) },
}));

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(protected readonly ctx: unknown) {}
  },
}));

vi.mock('~/worker/doorbell/postgres', () => ({
  queueOf: () => z.custom<PgBoss>().parse(queue.boss),
  refuseBypassingRole: async () => {},
  listenLive: async () => queue.live,
}));

const SPEC: QueueSpec = { name: 'test.queue', options: { expireInSeconds: 1800 }, concurrency: 50 };

const claimed = (id: number) =>
  z.custom<JobWithMetadata<unknown>>().parse({
    id: String(id),
    data: {},
    retryCount: 0,
    retryLimit: 2,
    signal: new AbortController().signal,
  });

const ring = () => {
  const setAlarm = vi.fn<(at: number) => Promise<void>>(async () => {});
  const runJob = vi.fn<() => Promise<never>>(() => new Promise(() => {}));

  const doorbell = new Doorbell(
    z
      .custom<DurableObjectState>()
      .parse({ storage: { setAlarm, kv: { list: () => [], put: () => {} } } }),
    z.custom<DoorbellEnv>().parse({
      JOBS: { version: async () => 'v1', queues: async () => [SPEC], runJob },
    }),
  );

  return { doorbell, setAlarm, runJob, alarms: () => setAlarm.mock.calls.map(([at]) => at) };
};

/** The object itself, on a clock of the test's: workerd can't be made to start one so slowly. */
describe('the doorbell’s ticks and its end', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('sets one alarm a tick, and fails the tick when it can’t', async () => {
    const { doorbell, setAlarm, alarms } = ring();

    await doorbell.alarm();
    await vi.advanceTimersByTimeAsync(0);
    expect(alarms()).toEqual([Date.now() + TICK_MS]);

    setAlarm.mockRejectedValueOnce(new Error('storage is away'));
    await expect(doorbell.alarm()).rejects.toThrow('storage is away');
  });

  it('is over with a tick before Postgres answers', async () => {
    const starting = Promise.withResolvers<void>();

    queue.boss.start.mockReturnValueOnce(starting.promise);

    const { doorbell } = ring();

    await doorbell.alarm();
    expect(queue.boss.work).not.toHaveBeenCalled();
    starting.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.boss.work).toHaveBeenCalledOnce();
  });

  it('closes what it was starting when it is replaced, and asks for no alarm', async () => {
    const starting = Promise.withResolvers<void>();

    queue.boss.start.mockReturnValueOnce(starting.promise);

    const { doorbell, alarms } = ring();

    await doorbell.wake();
    await vi.advanceTimersByTimeAsync(REPLACED_MS);
    expect(queue.boss.stop).not.toHaveBeenCalled();

    starting.resolve();
    await vi.advanceTimersByTimeAsync(REPLACED_MS);
    expect(queue.live.close).toHaveBeenCalledOnce();
    expect(queue.boss.stop).toHaveBeenCalledExactlyOnceWith({ graceful: false });
    expect(queue.boss.work).not.toHaveBeenCalled();
    expect(alarms()).toHaveLength(1);

    // It is asked again after all.
    await doorbell.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.boss.work).toHaveBeenCalledOnce();
  });

  it('is woken by a room at once, but no sooner than it tries again while Postgres is away', async () => {
    const { doorbell, alarms } = ring();
    const watch = () => doorbell.watchRoom('org:acme', ['org:acme'], null);

    await watch();
    expect(alarms()).toEqual([Date.now()]);

    queue.boss.start.mockRejectedValue(new Error('Postgres is away'));
    await doorbell.alarm();
    await vi.advanceTimersByTimeAsync(0);

    const planned = alarms();

    expect(planned.at(-1)).toBe(Date.now() + 5000);
    await watch();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await watch()).toMatchObject({ mode: 'polling' });
    expect(alarms()).toEqual(planned);

    // The alarm is late.
    await vi.advanceTimersByTimeAsync(1000);
    await watch();
    expect(alarms()).toEqual([...planned, Date.now()]);

    // Another copy runs instead.
    await vi.advanceTimersByTimeAsync(REPLACED_MS);
    await watch();
    expect(alarms()).toHaveLength(planned.length + 1);
    queue.boss.start.mockResolvedValue();
  });

  it('fails the jobs whose calls wait when it ends, and leaves the others their time', async () => {
    const { doorbell, runJob, alarms } = ring();

    await doorbell.alarm();
    await vi.advanceTimersByTimeAsync(0);

    const work = z.custom<Work>().parse(queue.boss.work.mock.calls[0]?.at(-1));

    void work(Array.from({ length: 24 }, (_, id) => claimed(id)));

    const last = work([claimed(24)]);

    await vi.advanceTimersByTimeAsync(0);
    expect(runJob).toHaveBeenCalledTimes(24);
    expect(alarms().at(-1)).toBe(Date.now());

    // No alarm comes: Cloudflare runs another copy.
    await vi.advanceTimersByTimeAsync(REPLACED_MS);
    expect(await last).toMatchObject([{ id: '24', status: 'failed' }]);
    expect(queue.boss.fail).toHaveBeenCalledOnce();
    expect(queue.boss.stop).toHaveBeenCalledExactlyOnceWith({ timeout: 1_800_000 });
  });
});
