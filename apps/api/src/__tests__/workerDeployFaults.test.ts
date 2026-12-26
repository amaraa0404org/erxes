import { setTimeout as sleep } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vite-plus/test';
import { repeatWhile } from '~/lib/sequence';
import { useTestDatabase } from './db';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

const MINUTE_MS = 60_000;

/** Core in Cloudflare's own runtime when a deploy, or what knows about deploys, doesn't work. */
describe('a deploy that goes wrong', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, deploy, deploysCore, cron } = useWorkers(t);

  /** Asks core once: how it answered, the deploy whose core did, and how long that took. */
  const call = async (org?: string, user?: string) => {
    const headers = worker.headers(await t.token(user, org));
    const from = Date.now();
    const answer = await fetch(worker.url('/core/v1/customers?limit=1'), { headers });

    await answer.text();

    return {
      status: answer.status,
      deploy: answer.headers.get('x-test-deploy'),
      ms: Date.now() - from,
    };
  };

  const health = async () => (await fetch(worker.url('/core/health'))).json();

  it('gives no call to a deploy that never took over, however long ago it was', async () => {
    const { deploy: before } = await call();
    const never = await deploy({ ago: 6 * MINUTE_MS });

    expect(await call()).toMatchObject({ status: 200, deploy: before });
    // Nobody used this one: its core starts now, and Cloudflare has only the new code for it.
    expect(await call(t.ids.otherOrg, t.ids.otherOwner)).toMatchObject({ status: 200 });
    expect(await health()).toMatchObject({ running: false });

    // Cron calls it: now it takes over.
    await cron();
    await vi.waitFor(async () => expect(await health()).toMatchObject({ running: true }), {
      timeout: 30_000,
      interval: 500,
    });
    await vi.waitFor(async () => expect(await call()).toMatchObject({ deploy: never }), {
      timeout: 30_000,
      interval: 500,
    });
  });

  it('doesn’t run while only its background core can start, and the cores before answer', async () => {
    const { deploy: before } = await call();

    await deploy({ how: 'half-broken' });
    await cron();
    // By then it has taken over the jobs.
    await sleep(8000);

    expect(await health()).toMatchObject({ running: false });
    expect(await call()).toMatchObject({ status: 200, deploy: before });

    await deploy();
    await cron();
    await vi.waitFor(async () => expect(await health()).toMatchObject({ running: true }), {
      timeout: 30_000,
      interval: 500,
    });
  });

  it('runs when its cores take a second to say how far they are', async () => {
    await deploy({ how: 'slow' });
    await cron();
    await vi.waitFor(async () => expect(await health()).toMatchObject({ running: true }), {
      timeout: 30_000,
      interval: 500,
    });
  });

  it('lets no call wait for a new core that doesn’t say how far it is', async () => {
    const before = await deploy();

    await cron();
    await vi.waitFor(async () => expect(await call()).toMatchObject({ deploy: before }), {
      timeout: 30_000,
      interval: 500,
    });

    await deploy({ how: 'silent' });

    const answer = await call();

    expect(answer).toMatchObject({ status: 200, deploy: before });
    expect(answer.ms).toBeLessThan(5000);

    await deploy();
  });

  it.each(['fails', 'hangs'] as const)(
    'answers in time while what knows the deploys %s, right after a deploy that lags',
    async (how) => {
      await call();
      await deploysCore(how);
      await deploy({ how: 'lags' });

      const answers: Awaited<ReturnType<typeof call>>[] = [];

      await repeatWhile(12, async () => {
        answers.push(...(await Promise.all([call(), call(t.ids.otherOrg, t.ids.otherOwner)])));
        await sleep(300);

        return true;
      });
      await deploysCore('answers');

      expect(answers.filter(({ status }) => status !== 200)).toEqual([]);
      expect(Math.max(...answers.map(({ ms }) => ms))).toBeLessThan(5000);

      await deploy();
      await cron();
      await vi.waitFor(async () => expect(await health()).toMatchObject({ running: true }), {
        timeout: 30_000,
        interval: 500,
      });
    },
  );
});
