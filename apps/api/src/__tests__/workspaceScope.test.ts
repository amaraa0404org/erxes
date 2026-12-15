import { users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { hashPassword } from '~/lib/crypto';
import { adminDb, currentToken, useTestDatabase } from './db';
import { PAT_ACME, PAT_GLOBEX, SAM_INITECH, useWorkspaces } from './workspaces.fixture';

describe('working in a linked organisation (X-Erxes-Org)', () => {
  useTestDatabase();

  const t = useWorkspaces();

  const globexOwner = () => t.server.client({ user: t.ids.globexOwner, org: t.ids.globex });

  it("keeps each organisation's records apart", async () => {
    const pat = await t.linkedPat();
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
    const pat = await t.linkedPat();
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

  it('refuses organisations the session is not linked to, never falling back', async () => {
    const pat = await t.linkedPat();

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
    const pat = await t.linkedPat();
    const globex = pat.inOrg(t.ids.globex);

    await globexOwner().users.disable({ id: t.ids.patGlobex });
    await expect(globex.auth.me({})).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
    expect((await pat.api.workspaces.list({})).organizations).toHaveLength(1);

    await globexOwner().users.enable({ id: t.ids.patGlobex });
    await expect(globex.auth.me({})).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });

    // Proving it again restores it; the home session never stopped working.
    await pat.api.workspaces.link({ ...PAT_GLOBEX, currentPassword: PAT_ACME.password });
    await expect(globex.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patGlobex } });
    await expect(pat.api.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patAcme } });
  });

  it('requires fresh proof in both directions after an administrator resets a password', async () => {
    const pat = await t.linkedPat();
    const reset = t.server.browser();
    const password = 'Changed-by-admin-1';

    await globexOwner().users.setPassword({ id: t.ids.patGlobex, password });

    try {
      await reset.api.auth.signIn({ email: PAT_GLOBEX.email, password });
      expect((await reset.api.workspaces.list({})).organizations).toHaveLength(1);
      await expect(reset.inOrg(t.ids.acme).auth.me({})).rejects.toMatchObject({
        code: 'WORKSPACE_UNAVAILABLE',
      });

      const linked = await reset.api.workspaces.link({
        ...SAM_INITECH,
        organizationId: t.ids.initech,
        currentPassword: password,
      });

      expect(linked.organizations.map((row) => row.orgId)).toEqual([t.ids.globex, t.ids.initech]);
      await expect(pat.inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
        code: 'WORKSPACE_UNAVAILABLE',
      });
    } finally {
      await globexOwner().users.setPassword({ id: t.ids.patGlobex, password: PAT_GLOBEX.password });
    }
  });

  it('ends when the member there signs out everywhere, keeping the home sign-in', async () => {
    const pat = await t.linkedPat();
    const globex = pat.inOrg(t.ids.globex);
    const cookie = pat.cookie();

    await globex.auth.signOutEverywhere({});
    expect(pat.cookie()).toBe(cookie);
    await expect(globex.auth.me({})).rejects.toMatchObject({ code: 'WORKSPACE_UNAVAILABLE' });
    await expect(pat.api.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patAcme } });
  });

  it('keeps the link and the home cookie when the member changes a password there', async () => {
    const pat = await t.linkedPat();
    const globex = pat.inOrg(t.ids.globex);
    const cookie = pat.cookie();
    const direct = t.server.browser();

    await direct.api.auth.signIn(PAT_GLOBEX);
    await globex.auth.changePassword({
      currentPassword: PAT_GLOBEX.password,
      newPassword: 'Globex-pass-2',
    });

    expect(pat.cookie()).toBe(cookie);
    await expect(globex.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patGlobex } });
    await expect(pat.api.auth.me({})).resolves.toMatchObject({ user: { id: t.ids.patAcme } });

    // The Globex member's other sessions ended.
    await expect(direct.api.auth.me({})).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    await adminDb()
      .update(users)
      .set({ passwordHash: await hashPassword(PAT_GLOBEX.password) })
      .where(eq(users.id, t.ids.patGlobex));
  });

  it('ends every tab when the home member signs out everywhere', async () => {
    const pat = await t.linkedPat();
    const cookie = pat.cookie();

    await pat.api.auth.signOutEverywhere({});
    await expect(t.server.browser(cookie).inOrg(t.ids.globex).auth.me({})).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });
});
