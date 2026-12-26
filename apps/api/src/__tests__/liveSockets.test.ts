import { once } from 'node:events';
import { request } from 'node:http';
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { LIVE_REFUSED, LIVE_REOPEN } from '@erxes/core-contract';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { WebSocket } from 'ws';
import { config } from '~/config';
import { liveHub } from '~/modules/live/hub';
import { useTestDatabase } from './db';
import { heard, openStream, startLive } from './liveStream';
import { useTwoOrgs } from './support';

const STREAM = '/core/v1/stream';

describe('a browser’s WebSocket for live updates', () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const stream = async (known: Record<string, string> = {}, user = t.ids.owner) =>
    openStream(
      t.url(`${STREAM}?${new URLSearchParams(known).toString()}`),
      t.headers(await t.token(user)),
    );

  /** What a stream that opens with this is told first: whether to ask for everything again. */
  const resyncs = async (known: Record<string, string>) => {
    const open = await stream(known);
    const { resync } = (await open.next('hello')).data;

    await open.close();

    return resync;
  };

  beforeAll(async () => {
    await startLive();
    // Until then a browser may know more than this server has heard: servers' clocks differ a little.
    await sleep(2500);
  });
  afterAll(() => liveHub().stop());
  afterEach(() => {
    config.live.maxStreams = 5000;
    vi.useRealTimers();
  });

  it('hears what it missed while it was away, before it is told that it is open', async () => {
    const before = await stream();
    const { at, run } = (await before.next('hello')).data;

    await before.close();
    // Longer than the margin for servers' clocks.
    await sleep(2500);

    const customer = await t.owner().customers.create({ firstName: 'Missed' });

    await vi.waitFor(() => expect(liveHub().recent.since(Date.now())).not.toEqual([]));

    const back = await stream({ since: String(at), run });

    expect((await back.next('hello')).data).toMatchObject({ resync: false });

    const [first] = back.events;

    expect(first).toMatchObject({ event: 'changed' });
    expect(JSON.stringify(first)).toContain(`timeline:customer:${customer.id}`);
    await back.close();
  });

  it('asks for everything again when nobody can say what it missed', async () => {
    const open = await stream();
    const { at, run } = (await open.next('hello')).data;
    const since = String(at);

    await open.close();

    expect(await resyncs({ since, run })).toBe(false);
    // The server it heard ended it once everything was said.
    expect(await resyncs({ since })).toBe(false);
    // One that stopped may have told it nothing for a while.
    expect(await resyncs({ since, run: 'another server' })).toBe(true);
    expect(await resyncs({ since: String(at - 120_000), run })).toBe(true);
    expect(await resyncs({ since: String(at + 3_600_000), run })).toBe(true);
    expect(await resyncs({ since: 'yesterday', run })).toBe(true);
  });

  it('ends once everything was said when the server stops, and loses nothing if that is heard late', async () => {
    const open = await stream();

    await open.next('hello');
    liveHub().emit('closing');

    const { code, reason } = await open.ended;

    expect(code).toBe(LIVE_REOPEN);

    const customer = await t.owner().customers.create({ firstName: 'In between' });

    // Longer than the margin for servers' clocks.
    await sleep(2500);

    const back = await stream({ since: reason });

    await back.hears(`timeline:customer:${customer.id}`);
    expect((await back.next('hello')).data).toMatchObject({ resync: false });
    await back.close();
  });

  it('ends at once on a server that newer ones replaced, which then has nobody to serve', async () => {
    const before = await stream();

    await before.next('hello');
    liveHub().setReplaced(true);

    const late = await stream();

    expect(await Promise.all([before.ended, late.ended])).toMatchObject([
      { code: LIVE_REOPEN },
      { code: LIVE_REOPEN },
    ]);
    expect(liveHub().listenerCount('state')).toBe(0);
    liveHub().setReplaced(false);
  });

  it('sends browsers on bit by bit when newer servers replaced it, and serves the rest meanwhile', async () => {
    const all = await Promise.all(
      [t.ids.owner, t.ids.member].flatMap((user) =>
        Array.from({ length: 10 }, () => stream({}, user)),
      ),
    );

    await Promise.all(all.map((open) => open.next('hello')));

    const customer = await t.owner().customers.create({ firstName: 'Meanwhile' });

    liveHub().setReplaced(true);

    const ends = (await Promise.all(all.map(({ ended }) => ended))).map(({ code, reason }) => {
      expect(code).toBe(LIVE_REOPEN);

      return Number(reason);
    });

    expect(Math.max(...ends) - Math.min(...ends)).toBeGreaterThan(50);
    expect(heard(all.at(-1)?.events ?? [])).toContain(`timeline:customer:${customer.id}`);
    expect(liveHub().listenerCount('state')).toBe(0);
    liveHub().setReplaced(false);
  });

  it('gives its place back when its browser is gone without a word', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const open = await stream();

    await vi.advanceTimersByTimeAsync(120_000);
    vi.useRealTimers();
    await open.ended;
    expect(liveHub().listenerCount('state')).toBe(0);
  });

  it('is closed when it says anything but a ping', async () => {
    const socket = new WebSocket(t.url(STREAM).replace('http', 'ws'), {
      headers: t.headers(await t.token(t.ids.owner)),
    });

    await once(socket, 'open');

    const closed = once(socket, 'close');

    socket.send('ping');
    socket.send('something else');
    expect((await closed)[0]).toBe(LIVE_REFUSED);
  });

  it('may break off its handshake', async () => {
    const { hostname, port } = new URL(t.url('/'));

    await Promise.all(
      Array.from({ length: 20 }, async (_, index) => {
        const socket = connect(Number(port), hostname);

        await once(socket, 'connect');
        socket.write(
          `GET ${STREAM} HTTP/1.1\r\nHost: ${hostname}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n`,
        );
        await sleep(index);
        socket.resetAndDestroy();
      }),
    );

    const after = await stream();

    expect(after.status).toBe(101);
    await after.close();
  });

  it('leaves other upgrades ordinary requests, with their body', async () => {
    const asked = request(t.url('/core/v1/auth/sign-in'), {
      method: 'POST',
      headers: {
        connection: 'Upgrade, HTTP2-Settings',
        upgrade: 'h2c',
        'content-type': 'application/json',
      },
    });

    asked.end(JSON.stringify({ email: 'nobody@mail.mn', password: 'x'.repeat(100) }));

    const status = await new Promise((resolve, reject) => {
      asked.on('error', reject);
      asked.on('response', (answer) => {
        answer.resume();
        resolve(answer.statusCode);
      });
    });

    expect(status).toBe(401);
  });

  it('opens no stream for another site’s page, which has the member’s cookie', async () => {
    const cookie = `erxes_session=${await t.token(t.ids.member)}`;
    const url = t.url('/core/v1/stream');
    const other = await openStream(url, { cookie, origin: 'https://elsewhere.example' });
    const own = await openStream(url, { cookie, origin: new URL(url).origin });

    expect([other.status, own.status]).toEqual([403, 101]);
    await own.close();
  });

  it('limits open streams per member', async () => {
    const streams = await Promise.all(Array.from({ length: 10 }, () => stream({}, t.ids.member)));
    const extra = await stream({}, t.ids.member);

    expect(streams.map((each) => each.status)).toEqual(Array.from({ length: 10 }, () => 101));
    expect(extra.status).toBe(429);

    await Promise.all([...streams, extra].map((each) => each.close()));
  });

  it('is refused when the server holds as many as it can', async () => {
    config.live.maxStreams = 1;

    const first = await stream();
    const second = await stream({}, t.ids.member);

    expect([first.status, second.status]).toEqual([101, 429]);
    await first.close();
    await vi.waitFor(async () => {
      const next = await stream({}, t.ids.member);

      await next.close();
      expect(next.status).toBe(101);
    });
  });
});
