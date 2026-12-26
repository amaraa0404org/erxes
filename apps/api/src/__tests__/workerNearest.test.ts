import { describe, expect, it } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

/** Core in Cloudflare's own runtime, where each object is as far from Postgres as the test says. */
describe('the core nearest to Postgres', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, owner, deploy, cron, distances, crash } = useWorkers(t);

  /** The object that answers the organisation's calls, by the end of its name. */
  const answering = async () => {
    const answer = await fetch(worker.url('/core/v1/auth/me'), {
      headers: worker.headers(await t.token(t.ids.member)),
    });

    expect(answer.status).toBe(200);

    return answer.headers.get('x-test-core')?.split(`org:${t.ids.org}`).at(-1);
  };

  /** A deploy that took over so long ago that calls go to its cores without asking for others. */
  const deployed = async (minutesAgo: number) => {
    await deploy({ ago: minutesAgo * 60_000 });
    await cron();
  };

  it('is a spare when the first object is far, for as long as the deploy lasts', async () => {
    await distances({ [`org:${t.ids.org}`]: 40, '/3': 2, '/6': 1, '/5': -1 });
    await deployed(40);

    expect(await answering()).toBe('/6');

    // Another one would be nearer now, and the core starts anew.
    await distances({ '/1': 0 });
    await crash(t.ids.org);

    expect(await answering()).toBe('/6');
  });

  it('takes live updates like any other', async () => {
    const stream = await openStream(
      worker.url('/core/v1/stream'),
      worker.headers(await t.token(t.ids.member)),
    );

    try {
      const customer = await owner().customers.create({ firstName: 'Nearby' });

      await stream.hears(`timeline:customer:${customer.id}`);
      expect(await answering()).toBe('/6');
    } finally {
      await stream.close();
    }
  });

  it('is the first object unless a spare is clearly nearer', async () => {
    await distances({ [`org:${t.ids.org}`]: 9, '/2': 5 });
    await deployed(30);

    expect(await answering()).toBe('');
  });

  it('is the first object when nobody can say how far Postgres is', async () => {
    await distances({
      [`org:${t.ids.org}`]: -1,
      ...Object.fromEntries(Array.from({ length: 8 }, (_, at) => [`/${at + 1}`, -1])),
    });
    await deployed(20);

    expect(await answering()).toBe('');
  });

  it('is found by asking Postgres when nothing is pretended', async () => {
    await distances({});
    await deployed(10);

    expect(await answering()).toMatch(/^(?:\/[1-8])?$/);
  });
});
