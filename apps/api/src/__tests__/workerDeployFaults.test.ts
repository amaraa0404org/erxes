import { describe, expect, it, vi } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

const MINUTE_MS = 60_000;

/** What a call may take, also on a busy computer. */
const SLOWEST_MS = 5000;

/** Core in Cloudflare's own runtime when a deploy, or what knows about deploys, doesn't work. */
describe('a deploy that goes wrong', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, deploy, deploysCore, cron } = useWorkers(t, { deploys: 5, broken: [2] });

  /** Asks core once: how it answered, and how long that took. */
  const call = async () => {
    const headers = worker.headers(await t.token());
    const from = Date.now();
    const answer = await fetch(worker.url('/core/v1/customers?limit=1'), { headers });

    await answer.text();

    return { status: answer.status, ms: Date.now() - from };
  };

  /** Opens a browser's stream and answers the deploy whose background core feeds it. */
  const streamedBy = async () => {
    const stream = await openStream(
      worker.url('/core/v1/stream'),
      worker.headers(await t.token(t.ids.member)),
    );

    try {
      await stream.next('hello');

      return stream.deploy;
    } finally {
      await stream.close();
    }
  };

  const settles = (deployed: string) =>
    vi.waitFor(async () => expect(await streamedBy()).toBe(deployed), {
      timeout: 30_000,
      interval: 500,
    });

  it('answers calls itself, and leaves the background to the one before until cron names it', async () => {
    const before = await streamedBy();
    const at = await deploy({ ago: 6 * MINUTE_MS });

    expect(await call()).toMatchObject({ status: 200 });
    expect(await streamedBy()).toBe(before);

    await cron();
    await settles(at);
  });

  it('leaves the background to the one before when its own can’t start', async () => {
    const before = await streamedBy();

    await deploy();
    await cron().catch(() => undefined);

    expect(await call()).toMatchObject({ status: 200 });
    expect(await streamedBy()).toBe(before);

    const repaired = await deploy();

    await settles(repaired);
  });

  it.each(['fails', 'hangs'] as const)(
    'answers in time while what knows the deploys %s',
    async (how) => {
      await deploysCore(how);

      const answers = await Promise.all(Array.from({ length: 10 }, call));

      expect(answers.filter(({ status }) => status !== 200)).toEqual([]);
      expect(Math.max(...answers.map(({ ms }) => ms))).toBeLessThan(SLOWEST_MS);
      await streamedBy();
      await deploysCore('answers');
    },
  );
});
