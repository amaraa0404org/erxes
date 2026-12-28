import { setTimeout as sleep } from 'node:timers/promises';
import { LIVE_REOPEN } from '@erxes/core-contract/liveSocket';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { signAccessToken } from '~/http/session';
import { adminDb } from './db';
import { of, openStream } from './liveStream';
import { useLiveRooms } from './workerLive.fixture';

const MINUTE_MS = 60_000;

/** "Try again later": what closes a WebSocket whose browser seems gone. */
const LOST = 1013;

/** A room (`erxes-live`) asks core each minute; here the test says when. */
describe('who may still listen on Cloudflare Workers', { timeout: 90_000 }, () => {
  const { t, worker, url, headers, listen, ask, newCustomer } = useLiveRooms();

  it('is not a session that ended: it hears goodbye', async () => {
    const [stream, stays] = await Promise.all([listen(), listen({}, t.ids.owner)]);

    await Promise.all([stream.next('hello'), stays.next('hello')]);
    await worker.client({ user: t.ids.member, org: t.ids.org }).auth.signOutOthers({});
    await ask('check');

    expect((await stream.next('bye')).data).toEqual({ reason: 'session-ended' });
    expect((await stream.ended).code).toBe(LIVE_REOPEN);
    await stays.hears(await newCustomer('Who stays'));
    await stays.close();
  });

  it('is not a cookie that expired: its browser opens with the one it has now', async () => {
    const token = await signAccessToken(t.ids.owner, t.ids.org, { ttlSeconds: 4 });
    const stream = await openStream(url(), { cookie: `erxes_session=${token}` });

    await stream.next('hello');
    await sleep(4000);
    await ask('check');

    const { code, reason } = await stream.ended;

    expect(code).toBe(LIVE_REOPEN);
    expect(Number(reason)).toBeGreaterThan(Date.now() - MINUTE_MS);
    expect(of(stream.events, 'bye')).toEqual([]);
  });

  it('is nobody of an organisation that closed, also when its signal was missed', async () => {
    const stream = await listen();

    await stream.next('hello');
    await adminDb().transaction(async (tx) => {
      // No trigger, so no signal.
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`insert into core_entitlements (org_id, org_status) values (${t.ids.org}, 'suspended')`,
      );
    });
    await ask('check');

    expect((await stream.ended).code).toBe(LIVE_REOPEN);
    expect(of(stream.events, 'bye')).toEqual([]);
    expect((await openStream(url(), await headers())).status).toBe(403);
  });

  it('is nobody the moment an organisation closes', async () => {
    const stream = await listen();

    await stream.next('hello');
    await adminDb().execute(
      sql`insert into core_entitlements (org_id, org_status) values (${t.ids.org}, 'suspended')`,
    );

    expect((await stream.ended).code).toBe(LIVE_REOPEN);
    expect(of(stream.events, 'resync')).toHaveLength(1);
  });

  it('is no browser that pinged nothing for two minutes', async () => {
    const stream = await listen();

    await stream.next('hello');
    await ask('check', MINUTE_MS);
    await stream.hears(await newCustomer('Not gone yet'));
    await ask('check', 3 * MINUTE_MS);
    expect((await stream.ended).code).toBe(LOST);
  });
});
