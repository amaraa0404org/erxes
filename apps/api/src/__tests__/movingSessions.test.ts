import { users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { memberCookie } from '~/http/memberCookies';
import { signJwt } from '~/lib/signing';
import { adminDb, currentToken, useTestDatabase } from './db';
import { ACME, GLOBEX, TODAY, useMovedWorkspaces } from './moving.fixture';
import { emailedCode } from './people';
import { PAT_ACME, PAT_GLOBEX } from './workspaces.fixture';

const BOSS = { email: 'boss@globex.mn', password: 'Boss-pass-1' };

/** Whose session a browser gets on its way from an old address, and who never gets one. */
describe('a session at a workspace’s old address and at today’s', () => {
  useTestDatabase();

  const t = useMovedWorkspaces();

  const setMember = (values: Partial<typeof users.$inferInsert>) =>
    adminDb().update(users).set(values).where(eq(users.id, t.ids.patGlobex));

  /** Pat with a session of its own at each address of Acme. */
  const patAtBoth = async () => {
    const pat = await t.patAtAcme();

    await t.signIn(pat, TODAY, PAT_ACME, t.ids.acme);

    return pat;
  };

  afterEach(() => setMember({ status: 'active' }));

  it('is one per workspace: signing out of one leaves the other', async () => {
    const tuya = await t.patAtAcme();

    await t.signIn(tuya, GLOBEX, PAT_GLOBEX);
    await tuya.open(`${ACME}/`);
    await tuya.open(`${GLOBEX}/`);

    expect(await t.memberNow(tuya, t.ids.acme)).toBe(t.ids.patAcme);
    expect(await t.memberNow(tuya, t.ids.globex)).toBe(t.ids.patGlobex);

    await t.signOut(tuya, TODAY, t.ids.acme);

    expect(await t.memberNow(tuya, t.ids.acme)).toBeNull();
    expect((await tuya.open(`${ACME}/`)).member).toBeNull();
    expect((await tuya.open(`${GLOBEX}/`)).member).toBe(t.ids.patGlobex);
  });

  it('is over at the old address once they signed out at today’s', async () => {
    const bat = await t.patAtAcme();

    await bat.open(`${ACME}/`);
    await t.signOut(bat, TODAY, t.ids.acme);

    expect(await bat.open(`${ACME}/`)).toMatchObject({ member: null, own: false });
    expect((await bat.call(`${ACME}/core/v1/auth/me`)).status).toBe(401);

    // Though each address had one of its own.
    const both = await patAtBoth();

    await t.signOut(both, TODAY, t.ids.acme);

    expect((await both.open(`${ACME}/`)).member).toBeNull();
    expect((await both.call(`${ACME}/core/v1/auth/me`)).status).toBe(401);
  });

  it('is over at today’s address once they signed out at the old one', async () => {
    const bat = await patAtBoth();

    await t.signOut(bat, ACME);

    expect((await bat.open(`${ACME}/`)).member).toBeNull();
    expect(await t.memberNow(bat, t.ids.acme)).toBeNull();
  });

  it('is over at every old address once the person signed out of their account', async () => {
    const shared = await t.patAtAcme();

    await t.signIn(shared, GLOBEX, PAT_GLOBEX);
    expect((await shared.open(`${GLOBEX}/`)).member).toBe(t.ids.patGlobex);
    await t.signOut(shared, TODAY, t.ids.globex);

    const { email } = PAT_ACME;

    await shared.call(`${TODAY}/core/v1/personal/start`, { email });
    await shared.call(`${TODAY}/core/v1/personal/verify`, { email, code: emailedCode(email) });
    expect(await t.memberNow(shared, t.ids.acme)).toBe(t.ids.patAcme);
    await t.signOut(shared, TODAY);

    expect(await shared.open(`${ACME}/`)).toMatchObject({ member: null, own: false });
    expect((await shared.call(`${ACME}/core/v1/auth/me`)).status).toBe(401);
    // Whoever left before them stays out too.
    expect((await shared.open(`${GLOBEX}/`)).member).toBeNull();
  });

  it('starts again when they sign in after that', async () => {
    const bat = await t.patAtAcme();

    await t.signOut(bat, ACME);
    // Sessions tell time in seconds.
    await adminDb().execute(sql`select pg_sleep(1.1)`);
    await t.signIn(bat, TODAY, PAT_ACME, t.ids.acme);

    expect((await bat.open(`${ACME}/`)).member).toBe(t.ids.patAcme);

    await t.signOut(bat, TODAY, t.ids.acme);
    await adminDb().execute(sql`select pg_sleep(1.1)`);
    await t.signIn(bat, ACME, PAT_ACME);

    expect((await bat.open(`${ACME}/`)).member).toBe(t.ids.patAcme);
  });

  it('ends at both with a disabled member or a changed password', async () => {
    const pat = await t.inAt(GLOBEX, PAT_GLOBEX);
    const moved = await t.inAt(GLOBEX, PAT_GLOBEX);

    await moved.open(`${GLOBEX}/`);
    await setMember({ status: 'disabled' });

    expect((await pat.open(`${GLOBEX}/`)).member).toBeNull();
    expect(await t.memberNow(moved, t.ids.globex)).toBeNull();

    await setMember({ status: 'active' });
    expect(await t.memberNow(moved, t.ids.globex)).toBe(t.ids.patGlobex);

    await adminDb()
      .update(users)
      .set({ sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, t.ids.patGlobex));

    expect((await pat.open(`${GLOBEX}/`)).member).toBeNull();
    expect(await t.memberNow(moved, t.ids.globex)).toBeNull();
  });

  it('comes of a ticket once, and only for a minute', async () => {
    const pat = await t.patAtAcme();
    const thief = t.browser();
    const { ticket } = await pat.leave(`${ACME}/`);

    expect((await pat.finish(ticket)).member).toBe(t.ids.patAcme);
    expect(await thief.finish(ticket)).toEqual({ member: null, own: false });
    expect(await t.memberNow(thief, t.ids.acme)).toBeNull();

    // Pat's own page loaded again: they are there already.
    expect((await pat.finish(ticket)).member).toBe(t.ids.patAcme);

    const forged = (typ: string, expiresInSeconds: number) =>
      signJwt(
        {
          org: t.ids.acme,
          member: { id: t.ids.patAcme, version: 1, session: 'made-up', since: 1 },
        },
        { typ, audience: 'erxes-move', jti: `${typ}${expiresInSeconds}`, expiresInSeconds },
      );

    expect((await thief.finish(await forged('erxes-move+jwt', -1))).member).toBeNull();
    expect((await thief.finish(await forged('erxes-left+jwt', 60))).member).toBeNull();
    expect((await thief.finish('nonsense')).member).toBeNull();
  });

  it('never comes of a form on another site, or at another workspace’s address', async () => {
    const pat = await t.patAtAcme();
    const victim = t.browser();
    const { ticket, to } = await pat.leave(`${ACME}/`);
    const moved = { ticket, to, kept: { 'erxes:ui:theme': '"dark"' } };

    const elsewhere = [
      'https://evil.example',
      'http://acme.old.example',
      'https://acme.old.example.evil.example',
      'https://a.acme.old.example',
      TODAY,
      'null',
      '',
    ];

    const answers = await Promise.all(elsewhere.map((origin) => victim.post(origin, moved)));

    expect(answers.map(({ status }) => status)).toEqual(elsewhere.map(() => 303));

    // An evil workspace's old address: its own page, and no ticket of another workspace.
    const page = await (await victim.post(GLOBEX, moved)).text();

    expect(page).toContain(`"org":"${t.ids.globex}"`);
    expect(page).not.toContain(ticket);

    // Nor does the last step answer another site.
    const last = await victim.call(
      `${TODAY}/core/v1/arrive/finish`,
      { ticket },
      { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' },
    );

    expect(last.status).toBe(403);
  });

  it('comes with no way to another site, and nothing it is sent runs', async () => {
    const victim = t.browser();
    const { ticket } = await victim.leave(`${ACME}/`);

    const page = async (to: string) => (await victim.post(ACME, { ticket, to, kept: {} })).text();

    expect(await page('//evil.example/')).toContain('"to":"/"');
    expect(await page('javascript:alert(1)')).toContain('"to":"/"');
    expect(await page('/x?</script><script>alert(1)</script>')).not.toContain('<script>alert');

    const refused = await victim.post('https://evil.example', {
      ticket,
      to: '//evil.example',
      kept: {},
    });

    expect(refused.headers.get('location')).toBe('/');
  });

  it('never replaces who works there already with somebody else', async () => {
    const boss = t.browser();
    const pat = await t.inAt(GLOBEX, PAT_GLOBEX);

    await t.signIn(boss, TODAY, BOSS, t.ids.globex);

    const { ticket } = await pat.leave(`${GLOBEX}/`);

    expect(await boss.finish(ticket)).toEqual({ member: t.ids.globexOwner, own: false });
    expect(await t.memberNow(boss, t.ids.globex)).toBe(t.ids.globexOwner);
  });

  it('opens no workspace with another one’s cookie, at any address', async () => {
    const token = await currentToken(t.ids.patAcme, t.ids.acme);
    const browser = t.browser();

    browser.jarOf(GLOBEX).set('erxes_session', token);
    expect((await browser.open(`${GLOBEX}/`)).member).toBeNull();

    browser.jarOf(GLOBEX).set(memberCookie(t.ids.globex), token);
    expect((await browser.open(`${GLOBEX}/`)).member).toBeNull();
    expect(await t.memberNow(browser, t.ids.globex)).toBeNull();
    expect(await t.memberNow(browser, t.ids.acme)).toBeNull();
  });
});
