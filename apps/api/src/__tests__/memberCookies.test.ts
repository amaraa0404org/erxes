import { newId } from '@erxes/core-db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { config } from '~/config';
import { memberCookie } from '~/http/memberCookies';
import { signAccessToken } from '~/http/session';
import { inOrder } from '~/lib/sequence';
import { currentToken, useTestDatabase } from './db';
import { verifyEmail } from './people';
import { PAT_ACME, PAT_GLOBEX, useWorkspaces } from './workspaces.fixture';

const SIGNED_OUT = { status: 401, code: 'UNAUTHORIZED' };

/** One browser, a member with a password of their own in each of two workspaces. */
describe('a browser signed in to two workspaces with two passwords', () => {
  useTestDatabase();

  const t = useWorkspaces();
  const secrets = { ...config.auth };

  let tuya: ReturnType<typeof t.server.browser>;

  beforeEach(async () => {
    const { email, password } = PAT_ACME;

    tuya = t.server.browser();
    await tuya.api.auth.signIn({ email, password, organizationId: t.ids.acme });
    await tuya.api.auth.signIn({ ...PAT_GLOBEX, organizationId: t.ids.globex });
  });

  afterEach(() => {
    Object.assign(config.auth, secrets, { multiOrg: true });
  });

  const memberAt = async (orgId: string, browser = tuya) =>
    (await browser.inOrg(orgId).auth.me({})).user.id;

  it('is each member in their own workspace, side by side', async () => {
    expect(await memberAt(t.ids.acme)).toBe(t.ids.patAcme);
    expect(await memberAt(t.ids.globex)).toBe(t.ids.patGlobex);
    // Neither opens a third.
    await expect(tuya.inOrg(t.ids.initech).auth.me({})).rejects.toMatchObject(SIGNED_OUT);

    const { personal, scoped, homeOrgId, organizations } = await tuya
      .inOrg(t.ids.globex)
      .workspaces.list({});

    expect({ personal, scoped, homeOrgId }).toEqual({
      personal: false,
      scoped: true,
      homeOrgId: t.ids.globex,
    });
    expect(organizations.map(({ orgId, userId }) => [orgId, userId])).toEqual([
      [t.ids.acme, t.ids.patAcme],
      [t.ids.globex, t.ids.patGlobex],
    ]);
  });

  it('leaves one and stays in the other, and a copy of the cookie is worth nothing', async () => {
    const copy = t.server.browser(tuya.cookie());

    await tuya.inOrg(t.ids.acme).auth.signOut({});

    await expect(memberAt(t.ids.acme)).rejects.toMatchObject(SIGNED_OUT);
    await expect(memberAt(t.ids.acme, copy)).rejects.toMatchObject(SIGNED_OUT);
    expect(await memberAt(t.ids.globex)).toBe(t.ids.patGlobex);
    expect(tuya.cookie()).toContain(memberCookie(t.ids.globex));
    expect(tuya.cookie()).not.toContain(memberCookie(t.ids.acme));
  });

  it('keeps the ten used last, so that a server still takes the cookies', async () => {
    const orgs = Array.from({ length: 12 }, () => newId());
    const now = Date.now();
    const held: string[] = [];

    vi.useFakeTimers({ toFake: ['Date'] });

    // The first an hour ago, the next two hours ago.
    await inOrder(orgs, async (org, index) => {
      vi.setSystemTime(now - (index + 1) * 3_600_000);

      const token = await signAccessToken(newId(), org, { ttlSeconds: 86_400 });

      held.push(`${memberCookie(org)}=${token}`);
    });

    vi.useRealTimers();

    const browser = t.server.browser(held.join('; '));

    await browser.api.auth.signIn({ ...PAT_GLOBEX, organizationId: t.ids.globex });

    const names = browser
      .cookie()
      .split('; ')
      .map((cookie) => cookie.split('=')[0]);

    expect(new Set(names)).toEqual(
      new Set([t.ids.globex, ...orgs.slice(0, 9)].map((org) => memberCookie(org))),
    );
    expect(browser.cookie().length).toBeLessThan(4500);
  });

  it('never opens a workspace with another one’s session under its name', async () => {
    const token = await signAccessToken(t.ids.patAcme, t.ids.acme);
    const forged = t.server.browser(`${memberCookie(t.ids.globex)}=${token}`);

    await expect(memberAt(t.ids.globex, forged)).rejects.toMatchObject(SIGNED_OUT);
    await expect(memberAt(t.ids.acme, forged)).rejects.toMatchObject(SIGNED_OUT);
  });

  it('keeps a session from before each workspace had its cookie', async () => {
    const token = await currentToken(t.ids.patAcme, t.ids.acme);
    const before = t.server.browser(`erxes_session=${token}`);

    expect(await memberAt(t.ids.acme, before)).toBe(t.ids.patAcme);
    await expect(memberAt(t.ids.globex, before)).rejects.toMatchObject(SIGNED_OUT);
  });

  it('is the person’s own once they sign in to their account', async () => {
    const token = await currentToken(t.ids.patAcme, t.ids.acme);
    const browser = t.server.browser(`erxes_session=${token}; ${tuya.cookie()}`);

    await verifyEmail(browser.api, PAT_ACME.email);

    // Theirs now goes by the account; the other workspace's own session stays.
    expect((await browser.api.personal.get({})).email).toBe(PAT_ACME.email);
    expect(browser.cookie()).not.toContain(memberCookie(t.ids.acme));
    expect(await memberAt(t.ids.acme, browser)).toBe(t.ids.patAcme);
    expect(await memberAt(t.ids.globex, browser)).toBe(t.ids.patGlobex);

    // Signing out of the account leaves that one alone.
    await browser.api.auth.signOut({});
    await expect(memberAt(t.ids.acme, browser)).rejects.toMatchObject(SIGNED_OUT);
    expect(await memberAt(t.ids.globex, browser)).toBe(t.ids.patGlobex);
  });

  it('stays signed in when the secret is replaced, until the old one goes', async () => {
    const before = config.auth.jwtSecret;

    config.auth.jwtSecret = 'a-new-secret-that-is-long-enough-1';
    await expect(memberAt(t.ids.acme)).rejects.toMatchObject(SIGNED_OUT);

    config.auth.retiredJwtSecrets = [before];
    expect(await memberAt(t.ids.acme)).toBe(t.ids.patAcme);

    // What today's secret signs is as good.
    const browser = t.server.browser();

    await browser.api.auth.signIn({ ...PAT_GLOBEX, organizationId: t.ids.globex });
    config.auth.retiredJwtSecrets = [];
    expect(await memberAt(t.ids.globex, browser)).toBe(t.ids.patGlobex);
  });
});
