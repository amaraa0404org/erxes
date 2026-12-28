import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { LIVE_PING, LIVE_PONG, LIVE_REFUSED } from '@erxes/core-contract/liveSocket';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { WebSocket } from 'ws';
import { adminDb } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { heard, of, openEvents, openStream } from './liveStream';
import { MARGIN_MS, SOON, useLiveRooms } from './workerLive.fixture';

/** Cloudflare puts an object to sleep that did nothing for ten seconds. */
const ASLEEP_MS = 12_000;

/** The connections of requests, jobs and rechecks: only they log in as the runtime role. */
const throughHyperdrive = async () => {
  const { rows } = await adminDb().execute<{ name: string }>(sql`
    select application_name as name from pg_stat_activity
    where datname = current_database() and usename = ${TEST_RUNTIME_ROLE}
  `);

  return rows;
};

/** Browsers' streams in their rooms (`erxes-live`), all in Cloudflare's own runtime. */
describe('live updates on Cloudflare Workers', { timeout: 90_000 }, () => {
  const rooms = useLiveRooms();
  const { t, url, headers, listen, ask, newCustomer, doorbell, cron } = rooms;

  it('reach an organisation’s browsers alone, and never wake the background core', async () => {
    await rooms.crash();
    expect(await rooms.isUp()).toBe(false);

    const [member, boss] = await Promise.all([listen(), listen({}, t.ids.owner)]);

    const stranger = await openStream(url(), await headers(t.ids.otherOwner, t.ids.otherOrg));

    expect((await member.next('hello')).data).toMatchObject({ mode: 'live', resync: true });

    const topic = await newCustomer('Seen');

    await Promise.all([member.hears(topic), boss.hears(topic)]);
    await rooms.other().customers.create({ firstName: 'Theirs' });
    await vi.waitFor(() => expect(heard(stranger.events)).toHaveLength(1), SOON);
    expect(heard(stranger.events)).not.toContain(topic);
    expect(await rooms.isUp()).toBe(false);

    await Promise.all([member.close(), boss.close(), stranger.close()]);
    await cron();
  });

  it('sleep while nothing changes, answer pings, and wake for the next change', async () => {
    const socket = new WebSocket(url().replace('http', 'ws'), { headers: await headers() });
    const said: string[] = [];

    socket.on('message', (data: Buffer) => said.push(data.toString()));
    await once(socket, 'open');
    await vi.waitFor(() => expect(said).toHaveLength(1), SOON);

    const begun = Number(await ask('begun'));

    await sleep(ASLEEP_MS);
    socket.send(LIVE_PING);
    await vi.waitFor(() => expect(said.at(-1)).toBe(LIVE_PONG), SOON);
    expect(await ask('begun')).toBe(begun);

    const topic = await newCustomer('After its sleep');

    await vi.waitFor(() => expect(said.at(-1)).toContain(topic), SOON);
    expect(await ask('begun')).toBe(begun + 1);

    socket.close();
    await once(socket, 'close');
  });

  it('keep whom a stream is for, and no token or cookie', async () => {
    const sent = await headers();
    const stream = await openStream(url(), sent);

    await stream.next('hello');

    const kept = String(await ask('kept'));

    expect(kept).toContain(t.ids.member);
    // A token's parts begin so.
    expect(JSON.stringify(sent)).toContain('eyJ');
    expect(kept).not.toContain('eyJ');
    await stream.close();
  });

  it('tell a browser that comes back what it missed, before they say that it is open', async () => {
    const before = await listen();
    const { at, run } = (await before.next('hello')).data;

    await before.close();
    await sleep(MARGIN_MS);

    // Someone else hears it, so the doorbell has too.
    const boss = await listen({}, t.ids.owner);
    const topic = await newCustomer('Missed');

    await boss.hears(topic);

    const back = await listen({ since: String(at), run });

    expect((await back.next('hello')).data).toMatchObject({ resync: false, run });
    expect(back.events[0]).toMatchObject({ event: 'changed' });
    expect(heard(back.events)).toContain(topic);

    const elsewhere = await listen({ since: String(at), run: 'another-run' });

    expect((await elsewhere.next('hello')).data).toMatchObject({ resync: true });
    await Promise.all([back.close(), elsewhere.close(), boss.close()]);
  });

  it('have every browser refetch once the doorbell is back from a crash', async () => {
    const stream = await listen();
    const { run } = (await stream.next('hello')).data;

    await rooms.crashDoorbell();
    await cron();
    await stream.next('resync');

    const again = await stream.next('hello', ({ data }) => data.run !== run);

    expect(again.data).toMatchObject({ mode: 'live', resync: false });
    // It knew the room from its own storage.
    await stream.hears(await newCustomer('After the crash'));
    await stream.close();
    await rooms.doorbellRuns();
  });

  it('have every browser poll while the doorbell has lost Postgres, and refetch once it is back', async () => {
    const stream = await listen();
    const { run } = (await stream.next('hello')).data;

    await adminDb().execute(sql`
      select pg_terminate_backend(pid) from pg_stat_activity
      where datname = current_database() and application_name = 'erxes-doorbell'
        and query like '%core_live%' and pid <> pg_backend_pid()
    `);
    await stream.next('hello', ({ data }) => data.mode === 'polling');

    const again = await stream.next('hello', ({ data }) => data.run !== run);

    expect(again.data).toMatchObject({ mode: 'live', resync: false });
    expect(of(stream.events, 'resync')).toHaveLength(1);
    await stream.hears(await newCustomer('After Postgres was lost'));
    await stream.close();
  });

  it('open again after their own crash, and nothing is missed', async () => {
    const stream = await listen();
    const { at, run } = (await stream.next('hello')).data;

    await sleep(MARGIN_MS);
    await ask('crash');
    await stream.ended;

    const topic = await newCustomer('During the crash');
    const back = await listen({ since: String(at), run });
    const { resync } = (await back.next('hello')).data;

    // The browser hears it, or that it should ask for everything.
    expect(resync || heard(back.events).includes(topic)).toBe(true);
    await back.hears(await newCustomer('After the crash'));
    await back.close();
  });

  it('close for whoever says anything but a ping, and hold ten a member', async () => {
    const streams = await Promise.all(Array.from({ length: 10 }, () => listen()));
    const extra = await openStream(url(), await headers());

    expect(extra.status).toBe(429);

    const socket = new WebSocket(url().replace('http', 'ws'), {
      headers: await headers(t.ids.owner),
    });

    await once(socket, 'open');
    socket.send('something else');
    expect((await once(socket, 'close'))[0]).toBe(LIVE_REFUSED);

    const nobody = await openStream(url(), {});

    expect(nobody.status).toBe(401);
    await Promise.all(streams.map((stream) => stream.close()));
  });

  it('come as Server-Sent Events too, and leave no database connection open', async () => {
    const events = await openEvents(url(), await headers());
    const sockets = await Promise.all(Array.from({ length: 5 }, () => listen()));

    expect(events).toMatchObject({ status: 200, type: 'text/event-stream; charset=utf-8' });
    expect((await events.next('hello')).data).toMatchObject({ mode: 'live' });

    await events.hears(await newCustomer('As events'));
    await vi.waitFor(async () => expect(await throughHyperdrive()).toEqual([]), SOON);
    await events.hears(await newCustomer('With no connection'));

    await events.close();
    await Promise.all(sockets.map((socket) => socket.close()));
    await vi.waitFor(async () => {
      // Whoever stops reading leaves their room: here workerd notices it by what it can't send.
      await newCustomer('To nobody');
      expect(await ask('kept')).toBe('[]');
    }, SOON);
    await vi.waitFor(async () => {
      expect(await ask('next-check')).toBeNull();
      expect(await doorbell()).toMatchObject({ rooms: 0 });
    }, SOON);
  });
});
