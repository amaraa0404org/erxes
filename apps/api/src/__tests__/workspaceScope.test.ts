import { accountCodes, accountMembers, newId, users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { adminDb, currentToken, useTestDatabase } from './db';
import { confirmByCode, emailedCode } from './people';
import { PAT_ACME, PAT_GLOBEX, useWorkspaces } from './workspaces.fixture';

describe('working in one of my workspaces (X-Erxes-Org)', () => {
  useTestDatabase();

  const t = useWorkspaces();

  const globexOwner = () => t.server.client({ user: t.ids.globexOwner, org: t.ids.globex });

  it("keeps each organisation's records apart", async () => {
    const pat = await t.patEverywhere();
    const globex = pat.inOrg(t.ids.globex);

    await pat.api.tags.create({ type: 'customer', name: 'acme-only' });
    await globex.tags.create({ type: 'customer', name: 'globex-only' });

    const names = async (api: typeof globex) =>
      (await api.tags.list({ type: 'customer' })).data.map((tag) => tag.name);

    expect(await names(pat.api)).toEqual(['acme-only']);
    expect(await names(globex)).toEqual(['globex-only']);
    expect(await names(globexOwner())).toEqual(['globex-only']);
  });

  it("acts with the member's own role there, as it is now", async () => {
    const pat = await t.patEverywhere();
    const globex = pat.inOrg(t.ids.globex);

    // An owner at Acme, a member at Globex.
    await expect(pat.api.webhooks.list({})).resolves.toBeDefined();
    await expect(globex.webhooks.list({})).rejects.toMatchObject({
      status: 403,
      code: 'NOT_ALLOWED',
    });

    await globexOwner().users.update({ id: t.ids.patGlobex, role: 'admin' });
    await expect(globex.webhooks.list({})).resolves.toBeDefined();
    await globexOwner().users.update({ id: t.ids.patGlobex, role: 'member' });
    await expect(globex.webhooks.list({})).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('refuses organisations the session is not in, never falling back', async () => {
    const pat = await t.patEverywhere();

    await expect(pat.inOrg(t.ids.initech).auth.me({})).rejects.toMatchObject({
      status: 403,
      code: 'WORKSPACE_UNAVAILABLE',
    });
    await expect(pat.inOrg('no-such-org').tags.list({ type: 'customer' })).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });

    // Header and query must agree; the query alone works where headers can't be set.
    const me = (query: string, header?: string) =>
      fetch(t.server.url(`/core/v1/auth/me${query}`), {
        headers: { cookie: pat.cookie(), ...(header ? { 'x-erxes-org': header } : {}) },
      });

    const viaQuery = await me(`?erxesOrg=${t.ids.globex}`);

    expect(viaQuery.status).toBe(200);
    expect(await viaQuery.json()).toMatchObject({ user: { id: t.ids.patGlobex } });
    expect((await me(`?erxesOrg=${t.ids.globex}`, t.ids.acme)).status).toBe(403);
    expect((await me(`?erxesOrg=${t.ids.globex}&erxesOrg=${t.ids.globex}`)).status).toBe(403);

    // Other credentials act only in their own organisation.
    const bearer = t.server.browser().inOrg(t.ids.globex);
    const token = await currentToken(t.ids.patAcme, t.ids.acme);

    const asBearer = await fetch(t.server.url('/core/v1/auth/me'), {
      headers: { authorization: `Bearer ${token}`, 'x-erxes-org': t.ids.globex },
    });

    expect(asBearer.status).toBe(403);
    await expect(bearer.auth.me({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('ends at once when the member there is disabled, and an enable does not revive it', async () => {
    const pat = await t.patEverywhere();
    const globex = pat.inOrg(t.ids.globex);

    await globexOwner().users.disable({ id: t.ids.patGlobex });
    await expect(globex.auth.me({})).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
    expect((await pat.api.workspaces.list({})).organizations).toHaveLength(1);

    await globexOwner().users.enable({ id: t.ids.patGlobex });
    await expect(globex.auth.me({})).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });

    // Proving that email again restores it; Acme never stopped working.
    await adminDb().delete(accountCodes);
    await pat.api.personal.start({ email: PAT_GLOBEX.email });
    await pat.api.personal.claim({ email: PAT_GLOBEX.email, code: emailedCode(PAT_GLOBEX.email) });
    await expect(globex.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patGlobex } });
    await expect(pat.api.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patAcme } });
  });

  it('comes back by itself when the member with my own email is enabled again', async () => {
    const pat = await t.pat();
    const id = newId();

    await adminDb().insert(users).values({
      id,
      orgId: t.ids.globex,
      email: PAT_ACME.email,
      role: 'member',
      status: 'active',
    });

    try {
      const names = async () =>
        (await pat.api.personal.get({})).organizations.map((row) => row.name);

      // Added to a workspace by its admin: there on the next look, with nothing to accept.
      expect(await names()).toEqual(['Acme', 'Globex']);
      await globexOwner().users.disable({ id });
      expect(await names()).toEqual(['Acme']);
      await globexOwner().users.enable({ id });
      expect(await names()).toEqual(['Acme', 'Globex']);
    } finally {
      await adminDb().delete(accountMembers).where(eq(accountMembers.userId, id));
      await adminDb().update(users).set({ email: 'pat-two@globex.mn' }).where(eq(users.id, id));
    }
  });

  it('leaves the password and sign-out of a person to their own account', async () => {
    const pat = await t.patEverywhere();
    const globex = pat.inOrg(t.ids.globex);

    for (const call of [
      () => globex.auth.security({}),
      () => globex.auth.activity({}),
      () => globex.auth.confirm({ way: 'password', value: PAT_GLOBEX.password }),
      () => globex.auth.changePassword({ newPassword: 'Globex-pass-2' }),
      () => globex.auth.twoFactorSetup({}),
      () => globex.auth.signOutOthers({}),
    ])
      await expect(call()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    // Nor may an admin there choose the password of someone's own account.
    await expect(
      globexOwner().users.setPassword({ id: t.ids.patGlobex, password: 'Changed-by-admin-1' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('ends every tab of the other browsers when the person signs out there', async () => {
    const other = await t.patEverywhere();
    const cookie = other.cookie();
    const pat = await t.pat();

    await confirmByCode(pat.api, PAT_ACME.email);
    await pat.api.personal.signOutOthers({});
    expect((await pat.inOrg(t.ids.globex).auth.me({})).organization.name).toBe('Globex');
    await expect(t.server.browser(cookie).inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('keeps a session named for one organisation in that one', async () => {
    const pat = await t.patAtAcme();

    expect(await pat.api.workspaces.list({})).toMatchObject({
      personal: false,
      organizations: [{ orgId: t.ids.acme, userId: t.ids.patAcme }],
    });
    // Signed out there: Globex has its own sign-in for them.
    await expect(pat.inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(pat.api.personal.get({})).rejects.toMatchObject({ status: 401 });
  });
});
