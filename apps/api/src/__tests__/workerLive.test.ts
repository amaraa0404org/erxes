import { setTimeout as sleep } from 'node:timers/promises';
import { LIVE_REOPEN } from '@erxes/core-contract';
import { describe, expect, it, vi } from 'vite-plus/test';
import { BACKGROUND, coreOfOrg } from '~/worker/route';
import { useTestDatabase } from './db';
import { of, openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { listening, useWorkers } from './workers';

/** Browsers' WebSockets on Workers: `Live` holds them, and the background core serves them. */
describe('live updates on Cloudflare Workers', { timeout: 60_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, owner, deploy, crash, cron, oldRunKeeps } = useWorkers(t);

  const listen = async (known = '', user = t.ids.member, org = t.ids.org) =>
    openStream(worker.url(`/core/v1/stream${known}`), worker.headers(await t.token(user, org)));

  it('reach a browser whose organisation’s core stopped', async () => {
    const stream = await listen();
    const customer = await owner().customers.create({ firstName: 'Before' });

    await stream.hears(`timeline:customer:${customer.id}`);
    await crash(coreOfOrg(t.ids.org));
    await t.owner().customers.update({ id: customer.id, firstName: 'After' });
    await vi.waitFor(() => expect(of(stream.events, 'changed').length).toBeGreaterThan(1));
    await stream.close();
  });

  it('come only from their own organisation, to whoever may listen', async () => {
    const [mine, theirs] = await Promise.all([
      listen(),
      listen('', t.ids.otherOwner, t.ids.otherOrg),
    ]);

    const nobody = await openStream(worker.url('/core/v1/stream'), {});
    const customer = await owner().customers.create({ firstName: 'Mine' });

    await mine.hears(`timeline:customer:${customer.id}`);
    expect(theirs.events.map(({ event }) => event)).toEqual(['hello']);
    expect(nobody.status).toBe(401);
    await Promise.all([mine.close(), theirs.close()]);
  });

  it('go on after a deploy, and nothing is asked for again', async () => {
    const before = await listen();

    await before.next('hello');
    await deploy();

    const said = await owner().customers.create({ firstName: 'During the deploy' });

    await before.hears(`timeline:customer:${said.id}`);

    const { code, reason } = await before.ended;

    expect(code).toBe(LIVE_REOPEN);

    // The browser hears of the end late, longer than the margin for servers' clocks.
    const next = await owner().customers.create({ firstName: 'Before it is back' });

    await sleep(2500);

    const after = await listen(`?since=${reason}`);

    await after.hears(`timeline:customer:${next.id}`);
    expect((await after.next('hello')).data).toMatchObject({ mode: 'live', resync: false });
    await after.close();
  });

  it('are over at once when the background core crashed, and everything is asked for again', async () => {
    const before = await listen();
    const { at, run } = (await before.next('hello')).data;
    const crashed = Date.now();

    await crash(BACKGROUND);
    await cron();

    expect((await before.ended).code).not.toBe(LIVE_REOPEN);
    expect(Date.now() - crashed).toBeLessThan(20_000);

    const after = await listen(`?since=${Math.max(at, Date.now())}&run=${encodeURIComponent(run)}`);

    expect((await after.next('hello')).data).toMatchObject({ mode: 'live', resync: true });
    await after.close();
  });

  it('stay open when a copy that was replaced says whom it serves', async () => {
    const stream = await listen();

    await stream.next('hello');
    await oldRunKeeps(coreOfOrg(t.ids.org));

    const customer = await owner().customers.create({ firstName: 'Still there' });

    await expect(stream.hears(`timeline:customer:${customer.id}`)).resolves.toBeUndefined();
    await stream.close();
  });

  it('let a member open no more than ten at once, and another once one closed', async () => {
    const open = await Promise.all(Array.from({ length: 10 }, () => listen()));

    expect(open.map(({ status }) => status)).toEqual(Array.from({ length: 10 }, () => 101));
    expect((await listen()).status).toBe(429);

    await open[0]?.close();

    const again = await listen();

    expect(again.status).toBe(101);
    await Promise.all([...open.slice(1), again].map((stream) => stream.close()));
  });
});

describe('the background core of the deploy before', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { worker, deploy, cron } = useWorkers(t);

  const listen = async () =>
    openStream(worker.url('/core/v1/stream'), worker.headers(await t.token(t.ids.member)));

  it('ends once its browsers moved on', async () => {
    const before = await listen();

    await before.next('hello');
    await deploy();
    await cron();
    await before.ended;

    const after = await listen();

    // It looks every 30 seconds.
    await vi.waitFor(async () => expect(await listening()).toBe(1), { timeout: 80_000 });
    await after.close();
  });
});
