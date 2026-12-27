import { accountMembers, newId, organizations, users } from '@erxes/core-db';
import { oidcSignIn } from '@erxes/extension';
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { useExtensions } from '~/extensions/extensions';
import { codeAt, currentStep } from '~/modules/auth/totp';
import { adminDb, useTestDatabase } from './db';
import { fakeOidc } from './fakeOidc';
import { rowOf, useOwners } from './ownDeletion.fixture';
import { confirmByCode, signUp } from './people';

describe('deleting a workspace that opens in its own way', { timeout: 120_000 }, () => {
  useTestDatabase();

  const { t, who, nara, remove, restore } = useOwners();
  const google = fakeOidc('https://accounts.google.test');

  afterEach(() => useExtensions([]));

  /** Nara on another browser, signed in at Google on the way to `next`. */
  const throughGoogle = async (next: string) => {
    const person = { sub: `google-${who.nara}`, email: who.nara, name: 'Nara' };

    const started = await fetch(t.server.url(`/core/v1/sign-in/google?next=${next}`), {
      redirect: 'manual',
    });

    const back = google.consent(started.headers.get('location') ?? '', person);

    const finished = await fetch(t.server.url(`${back.pathname}${back.search}`), {
      redirect: 'manual',
      headers: { cookie: started.headers.getSetCookie()[0]?.split(';')[0] ?? '' },
    });

    const session = finished.headers.getSetCookie().find((set) => set.startsWith('erxes_session='));

    return {
      page: finished.headers.get('location'),
      ...t.server.browser(session?.split(';')[0] ?? ''),
    };
  };

  it('asks an owner for the sign-in the workspace wants, and restores it after that', async () => {
    const owner = await nara();
    const { orgId } = owner;
    const refused = { status: 403, code: 'WORKSPACE_UNAVAILABLE' };

    useExtensions([
      {
        name: 'company',
        signIn: [oidcSignIn({ id: 'google', label: 'Google', ...google.options })],
        workspaces: {
          requiredSignIn: async (asked) => (asked.orgId === orgId ? 'google' : null),
        },
      },
    ]);

    await expect(owner.inOrg(orgId).auth.me({})).rejects.toMatchObject(refused);
    await expect(owner.api.personal.deletion({ organizationId: orgId })).rejects.toMatchObject(
      refused,
    );
    await expect(remove(owner, orgId)).rejects.toMatchObject(refused);
    expect(await rowOf(orgId)).toMatchObject({ deletedAt: null });

    const there = await throughGoogle('/profile/workspaces');

    expect(there.page).toBe('/profile/workspaces');
    await confirmByCode(there.api, who.nara);
    await remove(there, orgId);

    // On the first browser it is on the list, with the way to that sign-in.
    expect((await owner.api.personal.get({})).deleted).toMatchObject([
      {
        orgId,
        owned: {
          restorable: true,
          signIn: { label: 'Google', url: '/core/v1/sign-in/google' },
        },
      },
    ]);
    await expect(restore(owner, orgId)).rejects.toMatchObject(refused);

    const again = await throughGoogle('/profile/workspaces');

    expect((await again.api.personal.get({})).deleted).toMatchObject([{ owned: { signIn: null } }]);
    await restore(again, orgId);
    expect(await rowOf(orgId)).toMatchObject({ deletedAt: null });
  });

  it('lets an owner with two-factor sign-in there unlock it, and restore it', async () => {
    const owner = await nara();
    const { orgId } = owner;
    const id = newId();

    await adminDb()
      .insert(users)
      .values({ id, orgId, email: who.bold, role: 'owner', status: 'active' });

    const member = t.server.client({ user: id, org: orgId });
    const { secret } = await member.auth.twoFactorSetup({});
    const step = currentStep();

    await member.auth.twoFactorEnable({ code: codeAt(secret, step - 1) });
    await remove(owner, orgId);

    const bold = t.server.browser();

    await signUp(bold.api, { email: who.bold, fullName: 'Bold' });

    const { deleted, locked } = await bold.api.personal.get({});

    expect(deleted).toEqual([]);
    expect(locked).toMatchObject([{ orgId, name: 'Lake House', deleted: true }]);
    await expect(restore(bold, orgId)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await bold.api.personal.unlock({
      ticket: locked[0]?.ticket ?? '',
      code: codeAt(secret, step),
    });
    expect(await bold.api.personal.get({})).toMatchObject({
      locked: [],
      deleted: [{ orgId, owned: { restorable: true } }],
    });
    await restore(bold, orgId);
    expect(await rowOf(orgId)).toMatchObject({ deletedAt: null });

    // Over its last day, nothing is left to unlock.
    await remove(owner, orgId);
    await adminDb()
      .delete(accountMembers)
      .where(and(eq(accountMembers.orgId, orgId), eq(accountMembers.userId, id)));
    expect((await bold.api.personal.get({})).locked).toHaveLength(1);
    await adminDb()
      .update(organizations)
      .set({ purgeAt: sql`now()` })
      .where(eq(organizations.id, orgId));
    expect((await bold.api.personal.get({})).locked).toEqual([]);
  });
});
