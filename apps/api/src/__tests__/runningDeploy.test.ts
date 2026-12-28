import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { announce, readDeploys, type Running } from '~/worker/deploys';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');

const storage = () => {
  const values = new Map<string, Running>();

  return {
    get: async (key: string) => values.get(key),
    put: async (key: string, value: Running) => {
      values.set(key, value);
    },
  };
};

const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** A deploy made now, whose background core speaks to `store`. */
const deployTo = (store: ReturnType<typeof storage>) => {
  const deploy = new Date().toISOString();

  return {
    deploy,
    /** Its own half-minute tick. */
    ticks: (works = true, held: string[] = []) =>
      announce(store, { deploy, byCron: false, works, held }),
    /** Cron calls it, as it calls only the one that is live. */
    cron: (works = true) => announce(store, { deploy, byCron: true, works, held: [] }),
  };
};

/** Which deploy's background core works, as each says that it runs. */
describe('the running deploy', () => {
  beforeEach(() => vi.useFakeTimers({ now: NOW }));
  afterEach(() => vi.useRealTimers());

  it('is a newer one from its first word, whatever the older one still says', async () => {
    const store = storage();
    const old = deployTo(store);

    expect(await old.cron()).toBe('runs');
    later(60_000);

    const newer = deployTo(store);

    expect(await newer.ticks()).toBe('runs');
    expect(await old.ticks()).toBe('replaced');
    expect(await old.cron()).toBe('replaced');
    expect(await readDeploys(store)).toMatchObject({ running: newer.deploy, before: old.deploy });
  });

  it('is a newer one only once its jobs run', async () => {
    const store = storage();
    const old = deployTo(store);

    await old.cron();
    later(60_000);

    const newer = deployTo(store);

    expect(await newer.ticks(false)).toBe('next');
    expect(await old.ticks()).toBe('runs');
    expect(await readDeploys(store)).toMatchObject({ running: old.deploy });
    expect(await newer.ticks()).toBe('runs');
    expect(await old.ticks()).toBe('replaced');
  });

  it('stays the older one after a rollback, through whatever the newer ones say', async () => {
    const store = storage();
    const first = deployTo(store);

    await first.cron();
    later(60_000);

    const second = deployTo(store);

    await second.cron();
    later(60_000);

    const third = deployTo(store);

    await third.cron();

    const runs: string[] = [];

    // Back to the first: from now on cron calls only that, while the others tick on for an hour.
    for (const second30 of Array.from({ length: 120 }).keys()) {
      later(30_000);

      if ((await third.ticks()) === 'runs') runs.push('third');

      if ((await second.ticks()) === 'runs') runs.push('second');

      const turn = second30 % 2 ? await first.cron() : await first.ticks();

      if (turn === 'runs') runs.push('first');
    }

    expect(runs.lastIndexOf('third')).toBeLessThan(runs.indexOf('first'));
    expect(runs).not.toContain('second');
    // It took over within three minutes.
    expect(runs.filter((who) => who === 'first').length).toBeGreaterThan(114);
    expect(await readDeploys(store)).toMatchObject({ running: first.deploy, isHeard: true });
  });

  it('is a repaired one from its first word, also after a rollback', async () => {
    const store = storage();
    const good = deployTo(store);

    await good.cron();
    later(60_000);

    const bad = deployTo(store);

    await bad.cron();
    later(120_000);
    expect(await good.cron()).toBe('runs');
    later(60_000);

    const repaired = deployTo(store);

    expect(await repaired.ticks()).toBe('runs');
    expect(await readDeploys(store)).toMatchObject({ before: good.deploy });
  });

  it('is never one that was taken back before it could start', async () => {
    const store = storage();
    const good = deployTo(store);

    await good.cron();
    later(60_000);

    const bad = deployTo(store);

    later(6 * 60_000);
    await good.cron();
    expect(await bad.ticks()).toBe('replaced');
    expect(await good.ticks()).toBe('runs');
  });

  it('stays while cron names it each minute', async () => {
    const store = storage();
    const old = deployTo(store);

    await old.cron();
    later(1000);

    const newer = deployTo(store);

    await newer.cron();
    later(60_000);
    await newer.cron();
    later(60_000);
    expect(await old.cron()).toBe('replaced');
  });

  it('is not heard once cron calls one that can’t start, though the one before goes on', async () => {
    const store = storage();
    const old = deployTo(store);

    await old.cron();
    later(2 * 60_000);
    expect(await readDeploys(store)).toMatchObject({ isHeard: true });
    later(60_000);
    await old.ticks();
    expect(await readDeploys(store)).toMatchObject({ running: old.deploy, isHeard: false });
  });

  it('says which of its cores stay awake, as long as it is heard', async () => {
    const store = storage();
    const old = deployTo(store);

    await old.cron();
    await old.ticks(true, ['org:acme']);
    expect(await readDeploys(store)).toMatchObject({ held: ['org:acme'] });
    later(60_000);

    const newer = deployTo(store);

    await newer.ticks(true, ['org:globex']);
    await old.ticks(true, ['org:acme']);
    expect(await readDeploys(store)).toMatchObject({ held: ['org:globex'] });
    later(3 * 60_000);
    expect(await readDeploys(store)).toMatchObject({ held: [] });
  });
});
