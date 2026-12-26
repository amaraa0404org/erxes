import { describe, expect, it, vi } from 'vite-plus/test';
import { useTestDatabase } from './db';
import { openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

/** Core in Cloudflare's own runtime, where each object is as far from Postgres as the test says. */
describe('the core nearest to Postgres', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, owner, cron, crash, deploy, arrives, ...given } = useWorkers(t);
  const { distances, homes, note, nearest } = given;

  /** How far the first object and its spares are; those left out are far. */
  const placed = (first: number, spares: Record<string, number> = {}) =>
    distances({
      [`org:${t.ids.org}`]: first,
      ...Object.fromEntries(Array.from({ length: 8 }, (_, at) => [`/${at + 1}`, 60])),
      ...spares,
    });

  const call = async () => {
    const answer = await fetch(worker.url('/core/v1/auth/me'), {
      headers: worker.headers(await t.token(t.ids.member)),
    });

    expect(answer.status).toBe(200);

    return answer.headers;
  };

  /** Which object of the organisation this is, by the end of its name. */
  const endOf = (name: string | null) => name?.split(`org:${t.ids.org}`).at(-1);

  /** The object that answers the organisation's calls. */
  const answering = async () => endOf((await call()).get('x-test-core'));

  /** A deploy that took over so long ago that calls go to its cores without asking for others. */
  const deployed = async (minutesAgo: number) => {
    const at = await deploy({ ago: minutesAgo * 60_000 });

    await cron();

    return at;
  };

  it('is a spare when the first object is far, for as long as the deploy lasts', async () => {
    await placed(40, { '/3': 22, '/6': 14, '/5': -1 });
    await deployed(40);

    expect(await answering()).toBe('/6');

    // Another one would be nearer now, and the core starts anew.
    await placed(40, { '/1': 0 });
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

  it('takes a stream that comes first straight away: nothing passes it on for hours', async () => {
    await placed(40, { '/2': 1 });
    await deployed(35);

    const stream = await openStream(
      worker.url('/core/v1/stream'),
      worker.headers(await t.token(t.ids.member)),
    );

    await stream.close();
    expect(stream.headers.get('x-test-way')).toMatch(/\/2$/);
    expect(stream.headers.get('x-test-way')).not.toContain(',');
  });

  it('is looked for while the core of the deploy before answers', async () => {
    const before = (await call()).get('x-test-deploy');

    await placed(40, { '/4': 1 });
    await nearest('old');

    const at = await deploy();
    const from = Date.now();

    expect((await call()).get('x-test-deploy')).toBe(before);
    expect(Date.now() - from).toBeLessThan(2500);

    // Cloudflare runs the new code everywhere by now.
    await nearest('answers');
    await vi.waitFor(
      async () => {
        await cron();

        const answer = await call();

        expect(answer.get('x-test-deploy')).toBe(at);
        expect(endOf(answer.get('x-test-core'))).toBe('/4');
      },
      { timeout: 60_000, interval: 1000 },
    );
  });

  it('is noted, so nobody waits for a first object that sleeps', async () => {
    await placed(40, { '/5': 1 });

    const home = `${await deployed(28)}/org:${t.ids.org}`;

    expect(await answering()).toBe('/5');
    await vi.waitFor(async () => expect(await note(home)).toBe(`${home}/5`));

    const next = `${await deployed(26)}/org:${t.ids.org}`;

    await note(next, `${next}/3`);
    await homes('silent');

    try {
      const from = Date.now();

      expect(await answering()).toBe('/3');
      expect(Date.now() - from).toBeLessThan(5000);
    } finally {
      await homes('answers');
    }
  });

  it('is the first object unless a spare is clearly nearer', async () => {
    await placed(19, { '/2': 15 });
    await deployed(30);

    expect(await answering()).toBe('');
  });

  it('is the first object that is near: the others are not waited for', async () => {
    const silent = 20_000;
    const others = Object.fromEntries(Array.from({ length: 8 }, (_, at) => [`/${at + 1}`, silent]));

    await placed(40, { ...others, '/7': 9 });
    await deployed(25);

    const from = Date.now();

    expect(await answering()).toBe('/7');
    expect(Date.now() - from).toBeLessThan(2500);

    // One that is near itself starts no other one.
    await placed(9, { ...others, '/7': 0 });
    await deployed(22);

    expect(await answering()).toBe('');
  });

  it('is the first object when nobody can say how far Postgres is', async () => {
    await placed(-1, Object.fromEntries(Array.from({ length: 8 }, (_, at) => [`/${at + 1}`, -1])));
    await deployed(20);

    expect(await answering()).toBe('');

    // It asks again the next time it starts, and nobody goes on calling the first one.
    await placed(40, { '/3': 1 });
    await crash(t.ids.org);

    expect(await answering()).toBe('/3');
    await vi.waitFor(async () => expect(endOf((await call()).get('x-test-way'))).toBe('/3'));
    expect((await call()).get('x-test-way')).not.toContain(',');
  });

  it('is the only one there is in a deploy whose code knows no places', async () => {
    const before = await deploy({ how: 'placeless' });

    await cron();
    await vi.waitFor(async () => expect((await call()).get('x-test-deploy')).toBe(before), {
      timeout: 30_000,
      interval: 500,
    });

    // The new names start on that code too, and the question for the nearest goes to it.
    await placed(40, { '/4': 1 });
    await nearest('old');

    const at = await deploy({ how: 'lags' });

    const isAnswered = async () => {
      const from = Date.now();

      expect((await call()).get('x-test-deploy')).toBe(before);
      expect(Date.now() - from).toBeLessThan(2500);
    };

    await isAnswered();
    await arrives(at);
    await isAnswered();
    await isAnswered();
    await nearest('answers');
    await vi.waitFor(
      async () => {
        await cron();

        const answer = await call();

        expect(answer.get('x-test-deploy')).toBe(at);
        expect(endOf(answer.get('x-test-core'))).toBe('/4');
      },
      { timeout: 60_000, interval: 1000 },
    );
  });

  it('is found by asking Postgres when nothing is pretended', async () => {
    await distances({});
    await deployed(10);

    expect(await answering()).toMatch(/^(?:\/[1-8])?$/);
  });
});
