import { organizations } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { adminDb, currentToken, useTestDatabase } from './db';
import { ACME, GLOBEX, oldAddressOf, TODAY, useMovedWorkspaces } from './moving.fixture';
import { PAT_ACME, PAT_GLOBEX } from './workspaces.fixture';

/** Workspaces that had an address each, whose people come to the one all share now. */
describe('a workspace’s old address', () => {
  useTestDatabase();

  const t = useMovedWorkspaces();

  it('takes a person to the same page of today’s, signed in', async () => {
    const pat = await t.patAtAcme();
    const arrived = await pat.open(`${ACME}/contacts/customers?status=new&q=%D1%8B`);

    expect(arrived).toMatchObject({
      to: `/o/${t.ids.acme}/contacts/customers?status=new&q=%D1%8B`,
      member: t.ids.patAcme,
      own: true,
    });
    expect(await t.memberNow(pat, t.ids.acme)).toBe(t.ids.patAcme);
    expect(await t.memberNow(pat, t.ids.globex)).toBeNull();

    // The bookmark works every day, and changes nothing for whoever is there already.
    expect((await pat.open(`${ACME}/`)).member).toBe(t.ids.patAcme);
  });

  it('answers with a page nothing keeps, frames or learns from', async () => {
    const page = await (await t.patAtAcme()).visit(`${ACME}/reset-password?token=abc`);
    const policy = page.headers.get('content-security-policy');

    expect(page.headers.get('cache-control')).toBe('no-store');
    expect(page.headers.get('referrer-policy')).toBe('strict-origin');
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain(`form-action ${TODAY}`);
  });

  it('sends along what the browser kept, under the names it has now', async () => {
    const at = `erxes:o:${t.ids.acme}`;

    const { settings } = await (
      await t.patAtAcme()
    ).open(`${ACME}/`, {
      'erxes:ui:theme': '"dark"',
      'erxes:table:prefs:customers': '{"columns":["name"]}',
      'erxes:chat:draft:c1': '"Сайн уу"',
      'erxes:tabs:open': '["contacts","products"]',
      'erxes:tabs:last': '{"contacts":"/contacts/customers"}',
      'sales:board': '"b1"',
      'sales.held.["till 1"]': '[{"total":"171000"}]',
      'erxes:account:members': 'somebody',
      'erxes:stale-build:x': '1',
    });

    expect(settings.views).toEqual([
      ['erxes:ui:theme', '"dark"'],
      [`${at}:view:table:prefs:customers`, '{"columns":["name"]}'],
    ]);
    // A plugin's are there by its own name too, for one that reads the browser's storage itself.
    expect(settings.own.map(([name]) => name)).toEqual([
      `${at}:tabs`,
      `${at}:chat:draft:c1`,
      `${at}:sales:board`,
      'sales:board',
      `${at}:sales.held.["till 1"]`,
      'sales.held.["till 1"]',
    ]);
    expect(JSON.parse(settings.own[0]?.[1] ?? '')).toEqual({
      owner: '',
      tabs: [
        { orgId: t.ids.acme, appId: 'contacts' },
        { orgId: t.ids.acme, appId: 'products' },
      ],
      last: { [t.ids.acme]: { contacts: '/contacts/customers' } },
    });
  });

  it('takes someone signed out to the page asked for, its sign-in page to the one it was for', async () => {
    const stranger = t.browser();
    const now = `/o/${t.ids.acme}`;
    const to = async (page: string) => (await stranger.open(`${ACME}${page}`)).to;
    const signIn = (next: string) => to(`/sign-in?next=${encodeURIComponent(next)}`);

    expect(await stranger.open(`${ACME}/deals?id=1`)).toMatchObject({
      to: `${now}/deals?id=1`,
      member: null,
    });
    expect(await signIn('/deals?id=1')).toBe(`${now}/deals?id=1`);
    expect(await to('/sign-in')).toBe(`${now}/`);
    expect(await to('/gateway/pl:core/core-login?token=old')).toBe(`${now}/`);
    expect(await to(`${now}/deals`)).toBe(`${now}/deals`);
    // Never another site, however it is spelled.
    expect(await signIn('//evil.example/x')).toBe(`${now}/`);
    expect(await signIn('/\\evil.example')).toBe(`${now}/`);
    expect(await signIn('https://evil.example')).toBe(`${now}/`);
  });

  it('speaks of a name nobody has as of any workspace that is not there', async () => {
    const answer = await t.browser().visit(`${oldAddressOf('nobody')}/deals`);

    expect(answer.status).toBe(302);
    expect(answer.headers.get('location')).toBe(`${TODAY}/o/nobody/`);
  });

  it('leads to the page of a deleted workspace while it can be restored', async () => {
    const set = (values: Partial<typeof organizations.$inferInsert>) =>
      adminDb().update(organizations).set(values).where(eq(organizations.id, t.ids.initech));

    await set({ deletedAt: new Date(), purgeAt: new Date(Date.now() + 60_000) });

    const { to } = await t.browser().open(`${oldAddressOf('initech')}/`);

    expect(to).toBe(`/o/${t.ids.initech}/`);
    await set({ deletedAt: null, purgeAt: null });
  });

  it('answers a program itself, and never sends it on', async () => {
    const program = t.browser();
    const discovery = `${ACME}/.well-known/oauth-authorization-server/core/v1`;
    const bearer = { authorization: `Bearer ${await currentToken(t.ids.patAcme, t.ids.acme)}` };

    const status = async (path: string, headers: Record<string, string> = {}) =>
      (await program.ask(`${ACME}${path}`, { headers })).status;

    expect(await status('/core/v1/auth/me', bearer)).toBe(200);
    expect(await status('/core/v1/auth/me')).toBe(401);
    expect(await status('/core/v1/.well-known/jwks.json')).toBe(200);
    expect(await status('/core/v1/files/signed/nothing')).toBe(403);
    expect(await (await program.ask(discovery)).json()).toMatchObject({
      issuer: `${ACME}/core/v1`,
    });
  });

  it('gives a program that asks for a page only the way to it, and a part of a page nothing', async () => {
    const link = await t.browser().ask(`${ACME}/deals`);

    const part = await t.browser().ask(`${ACME}/old.png`, {
      headers: { 'sec-fetch-dest': 'image' },
    });

    expect(link.status).toBe(302);
    expect(link.headers.get('location')).toBe(`${TODAY}/o/${t.ids.acme}/deals`);
    expect(part.status).toBe(404);
  });

  it('takes the sign-in of an app along with the address the app knows', async () => {
    const pat = await t.patAtAcme();
    const { to } = await pat.open(`${ACME}/core/v1/oauth/authorize?client_id=x&state=s`);
    const { pathname, searchParams } = new URL(to, TODAY);

    expect(pathname).toBe('/core/v1/oauth/authorize');
    expect(Object.fromEntries(searchParams)).toEqual({
      client_id: 'x',
      state: 's',
      erxesOrg: t.ids.acme,
      erxesAt: ACME,
    });
  });

  it('signs in to its own workspace, though the call names none', async () => {
    const browser = t.browser();

    expect(await t.signIn(browser, ACME, PAT_ACME)).toBe(200);
    expect(browser.cookies(ACME)).toContain('erxes_session=');
    expect(await t.signIn(browser, ACME, PAT_GLOBEX)).toBe(401);
    expect(await t.signIn(browser, oldAddressOf('nobody'), PAT_ACME)).toBe(401);

    const ways = await browser.call(`${GLOBEX}/core/v1/auth/sign-in/providers`);
    const { email } = PAT_ACME;
    const reset = await browser.call(`${ACME}/core/v1/auth/password-reset`, { email });

    expect(await ways.json()).toEqual({ organization: 'Globex', password: true, providers: [] });
    expect(reset.status).toBe(200);
  });
});
