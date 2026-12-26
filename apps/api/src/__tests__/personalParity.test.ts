import { auditLogs, newId, oauthClients, oauthRefreshTokens, users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { sha256 } from '~/lib/crypto';
import { adminDb, useTestDatabase } from './db';
import { signUp, verifyEmail } from './people';
import { SAM_INITECH, useWorkspaces } from './workspaces.fixture';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0s0AAAAASUVORK5CYII=',
  'base64',
);

const login = {
  email: 'sara@example.test',
  fullName: 'Sara Enkh',
  password: 'Personal-pass-1',
};

describe('personal profile parity & cross-org lifecycle', () => {
  useTestDatabase();
  const t = useWorkspaces();
  const registration = config.auth.registration;

  beforeEach(() => {
    config.auth.registration = true;
  });

  afterEach(() => {
    config.auth.registration = registration;
  });

  it('syncs identity details, links, notification categories and startup choices across workspaces', async () => {
    const pat = await t.patEverywhere();

    await pat.api.personal.update({
      fullName: 'Pat Dorj',
      phone: '+976 9911 2233',
      description: 'Operations lead',
      links: { website: 'https://erxes.io', github: 'https://github.com/pat' },
      notificationGroups: { assigned: 'inbox', mentions: 'off' },
      appearance: { landing: 'profile', startPage: 'contacts' },
    });

    const me = await pat.api.personal.get({});
    expect(me.fullName).toBe('Pat Dorj');
    expect(me.phone).toBe('+976 9911 2233');
    expect(me.description).toBe('Operations lead');
    expect(me.links).toEqual({ website: 'https://erxes.io', github: 'https://github.com/pat' });
    expect(me.notificationGroups).toEqual({ assigned: 'inbox', mentions: 'off' });
    expect(me.appearance.landing).toBe('profile');
    expect(me.appearance.startPage).toBe('contacts');

    const globexUser = (await pat.inOrg(t.ids.globex).auth.me({})).user;
    expect(globexUser.fullName).toBe('Pat Dorj');
    expect(globexUser.phone).toBe('+976 9911 2233');
    expect(globexUser.description).toBe('Operations lead');
    expect(globexUser.links).toEqual({
      website: 'https://erxes.io',
      github: 'https://github.com/pat',
    });

    const globexNotif = await pat.inOrg(t.ids.globex).notifications.settings({});
    expect(globexNotif.groups.find((g) => g.key === 'assigned')?.delivery).toBe('inbox');
    expect(globexNotif.groups.find((g) => g.key === 'mentions')?.delivery).toBe('off');

    await expect(
      pat.api.personal.update({ notificationGroups: { security: 'off' } }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('uploads, serves with strict org isolation, syncs and removes personal avatars', async () => {
    const owner = await t.patAtAcme();
    const person = t.server.browser();
    const email = 'avatar-user@example.test';
    await signUp(person.api, { ...login, email });
    await owner.api.users.invite({ email });
    await person.api.personal.acceptInvitation({ organizationId: t.ids.acme });

    const { token, upload } = await person.api.personal.avatarUpload({
      contentType: 'image/png',
      size: TINY_PNG.length,
    });

    const put = await fetch(t.server.url(upload.url), {
      method: upload.method,
      headers: upload.headers,
      body: TINY_PNG,
    });

    expect(put.status).toBe(204);

    const { avatarUrl } = await person.api.personal.avatarComplete({ token });
    expect(avatarUrl).toMatch(/^\/core\/v1\/avatars\/[A-Za-z0-9]+\?v=[A-Za-z0-9]+$/);
    expect((await person.api.personal.get({})).avatarUrl).toBe(avatarUrl);
    expect((await person.inOrg(t.ids.acme).auth.me({})).user.avatarUrl).toBe(avatarUrl);

    // Self can fetch (302 redirect to signed storage URL)
    const ownFetch = await fetch(t.server.url(avatarUrl), {
      headers: { cookie: person.cookie() },
      redirect: 'manual',
    });

    expect(ownFetch.status).toBe(302);

    // Teammate in shared workspace (Acme) can fetch
    const teammateFetch = await fetch(t.server.url(avatarUrl), {
      headers: { cookie: owner.cookie() },
      redirect: 'manual',
    });

    expect(teammateFetch.status).toBe(302);

    // Member in unrelated workspace (Initech) cannot fetch
    const outsider = t.server.browser();
    await outsider.api.auth.signIn({ ...SAM_INITECH, subdomain: 'initech' });

    const outsiderFetch = await fetch(t.server.url(avatarUrl), {
      headers: { cookie: outsider.cookie() },
      redirect: 'manual',
    });

    expect(outsiderFetch.status).toBe(404);

    // Unauthenticated request gets 401
    const anonFetch = await fetch(t.server.url(avatarUrl), { redirect: 'manual' });
    expect(anonFetch.status).toBe(401);

    // Removing clears account, storage and synced workspace avatar
    await person.api.personal.avatarRemove({});
    expect((await person.api.personal.get({})).avatarUrl).toBeNull();
    expect((await person.inOrg(t.ids.acme).auth.me({})).user.avatarUrl).toBeNull();

    const afterRemove = await fetch(t.server.url(avatarUrl), {
      headers: { cookie: person.cookie() },
      redirect: 'manual',
    });

    expect(afterRemove.status).toBe(404);
  });

  it('records account sign-ins and security events and blocks org-admin password overrides', async () => {
    const owner = await t.patAtAcme();
    const person = t.server.browser();
    const email = 'activity-user@example.test';
    await signUp(person.api, { ...login, email });
    await owner.api.users.invite({ email });
    await person.api.personal.acceptInvitation({ organizationId: t.ids.acme });

    const memberId = (await person.inOrg(t.ids.acme).auth.me({})).user.id;

    // Org admin cannot overwrite password of a member backed by an independent personal account
    await expect(
      owner.api.users.setPassword({ id: memberId, password: 'Admin-override-1' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    // Failed sign-in + successful sign-in + password change all appear in activity
    const probe = t.server.browser();
    await expect(
      probe.api.auth.signIn({ email, password: 'Wrong-password-9' }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });

    await probe.api.auth.signIn({ email, password: login.password });
    await probe.api.personal.confirm({ way: 'password', value: login.password });
    await probe.api.personal.changePassword({ newPassword: 'Personal-pass-2' });

    const activity = await probe.api.personal.activity({});
    const actions = activity.map((item) => item.action);
    expect(actions).toContain('account.sign_in_failed');
    expect(actions).toContain('account.signed_in');
    expect(actions).toContain('account.password_changed');
  });

  it('lists, accepts and declines pending invitations and enforces LAST_OWNER on leave', async () => {
    const acmeOwner = await t.patAtAcme();
    const globexOwner = t.server.browser();
    await globexOwner.api.auth.signIn({
      email: 'boss@globex.mn',
      password: 'Boss-pass-1',
      subdomain: 'globex',
    });

    const person = t.server.browser();
    const email = 'invitee@example.test';
    await signUp(person.api, { ...login, email });

    await acmeOwner.api.users.invite({ email });
    await globexOwner.api.users.invite({ email });

    const pending = await person.api.personal.invitations({});
    expect(pending.map((item) => item.orgId).toSorted()).toEqual(
      [t.ids.acme, t.ids.globex].toSorted(),
    );

    // Decline Globex, accept Acme
    await person.api.personal.declineInvitation({ organizationId: t.ids.globex });
    await person.api.personal.acceptInvitation({ organizationId: t.ids.acme });

    expect(await person.api.personal.invitations({})).toEqual([]);
    expect((await person.api.personal.get({})).organizations.map((o) => o.orgId)).toEqual([
      t.ids.acme,
    ]);

    // Create own workspace where person is the sole owner -> leave must fail with LAST_OWNER
    const { orgId: soloOrg } = await person.api.personal.create({ name: 'Solo Studio' });
    await expect(person.api.personal.leave({ organizationId: soloOrg })).rejects.toMatchObject({
      code: 'LAST_OWNER',
    });

    // Leaving Acme (where person is a regular member) succeeds and revokes access
    await person.api.personal.leave({ organizationId: t.ids.acme });
    expect((await person.api.personal.get({})).organizations.map((o) => o.orgId)).toEqual([
      soloOrg,
    ]);
    await expect(person.inOrg(t.ids.acme).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });
  });

  it('lists and revokes authorized OAuth apps across accessible workspaces', async () => {
    const pat = await t.patEverywhere();
    const clientId = newId();
    const familyId = newId();

    await adminDb()
      .insert(oauthClients)
      .values({
        id: clientId,
        name: 'Desktop MCP Client',
        redirectUris: ['http://127.0.0.1:4321/callback'],
      });

    const [globexMember] = await adminDb()
      .select({ sessionVersion: users.sessionVersion })
      .from(users)
      .where(eq(users.id, t.ids.patGlobex))
      .limit(1);

    if (!globexMember) throw new Error('expected globex member');

    await adminDb()
      .insert(oauthRefreshTokens)
      .values({
        id: newId(),
        orgId: t.ids.globex,
        clientId,
        userId: t.ids.patGlobex,
        familyId,
        tokenHash: sha256('secret-refresh-token'),
        scope: 'mcp offline_access',
        sessionVersion: globexMember.sessionVersion,
        expiresAt: new Date(Date.now() + 86_400_000),
      });

    const apps = await pat.api.personal.authorizedApps({});
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({
      familyId,
      name: 'Desktop MCP Client',
      workspace: 'Globex',
    });

    // Somebody else sees and ends nothing of it.
    const sam = t.server.browser();

    await verifyEmail(sam.api, 'sam@initech.mn');
    expect(await sam.api.personal.authorizedApps({})).toEqual([]);
    await expect(sam.api.personal.revokeApp({ familyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await pat.api.personal.revokeApp({ familyId });
    expect(await pat.api.personal.authorizedApps({})).toEqual([]);
    await expect(pat.api.personal.revokeApp({ familyId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    // The workspace's own log says who ended it.
    expect(
      await adminDb().select().from(auditLogs).where(eq(auditLogs.action, 'auth.app_revoked')),
    ).toMatchObject([{ orgId: t.ids.globex, actorId: t.ids.patGlobex, targetId: familyId }]);

    // Clean up global oauth client row
    await adminDb().delete(oauthClients).where(eq(oauthClients.id, clientId));
  });
});
