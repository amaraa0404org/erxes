import { accountEvents, accounts, users, withAccount, withOrg, withSystem } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { adminDb, dbError, useTestDatabase } from './db';
import { accountCount, bindingsOf, eventsOf, useProfiles } from './profile.fixture';
import { PAT_ACME } from './workspaces.fixture';

describe('the personal profile when access ends', () => {
  useTestDatabase();

  const t = useProfiles();

  /** Pat linked and sharing the Acme profile, named, with Globex. */
  const sharedPat = async () => {
    const pat = await t.linkedPat();

    await pat.api.profile.update({ fullName: 'Pat everywhere' });
    await pat.api.profile.share({ organizationId: t.ids.globex });

    return pat;
  };

  it('ends a share when the organisation is unlinked: each keeps its own', async () => {
    const pat = await sharedPat();

    await pat.api.workspaces.unlink({ organizationId: t.ids.globex });

    const globex = await t.patAtGlobex();

    await expect(globex.api.profile.get({})).resolves.toMatchObject({
      fullName: null,
      memberships: [{ orgId: t.ids.globex, kind: 'own' }],
    });
    await expect(pat.api.profile.get({})).resolves.toMatchObject({
      fullName: 'Pat everywhere',
      memberships: [{ orgId: t.ids.acme }],
    });
    expect((await eventsOf('account.unshared'))[0]?.metadata).toMatchObject({
      orgId: t.ids.globex,
      reason: 'unlinked',
    });
  });

  it('gives a member reset by an admin there a new profile, not the shared one', async () => {
    const pat = await sharedPat();
    const owner = t.server.client({ user: t.ids.globexOwner, org: t.ids.globex });

    await owner.users.setPassword({ id: t.ids.patGlobex, password: 'Globex-reset-2' });

    const globex = await t.patAtGlobex('Globex-reset-2');

    await expect(globex.api.profile.get({})).resolves.toMatchObject({
      fullName: null,
      memberships: [{ orgId: t.ids.globex, kind: 'own' }],
    });
    await expect(pat.api.profile.get({})).resolves.toMatchObject({
      fullName: 'Pat everywhere',
      memberships: [{ orgId: t.ids.acme }],
    });
    expect(await eventsOf('account.detached')).toHaveLength(1);
    // The ended binding is gone, not waiting to come back.
    expect(await bindingsOf(t.ids.patGlobex)).toMatchObject([{ kind: 'own' }]);

    await owner.users.setPassword({ id: t.ids.patGlobex, password: 'Globex-pass-1' });
  });

  it('outlives losing the workspace it was made in, which then starts afresh', async () => {
    await sharedPat();

    // Pat's Acme membership ends (disabled: its sessions end).
    await adminDb()
      .update(users)
      .set({ status: 'disabled', sessionVersion: sql`${users.sessionVersion} + 1` })
      .where(eq(users.id, t.ids.patAcme));

    try {
      const globex = await t.patAtGlobex();

      await expect(globex.api.profile.get({})).resolves.toMatchObject({
        fullName: 'Pat everywhere',
        memberships: [{ orgId: t.ids.globex, kind: 'joined' }],
      });

      await adminDb().update(users).set({ status: 'active' }).where(eq(users.id, t.ids.patAcme));

      // Whoever holds the Acme membership now doesn't inherit the profile.
      const acme = await t.patAtAcme();

      await expect(acme.api.profile.get({})).resolves.toMatchObject({
        fullName: null,
        memberships: [{ orgId: t.ids.acme, kind: 'own' }],
      });
      await expect(globex.api.profile.get({})).resolves.toMatchObject({
        fullName: 'Pat everywhere',
      });
    } finally {
      await adminDb().update(users).set({ status: 'active' }).where(eq(users.id, t.ids.patAcme));
    }
  });

  it("keeps the profile through the member's own password change and sign-out everywhere", async () => {
    const pat = await sharedPat();

    await pat.api.auth.changePassword({
      currentPassword: PAT_ACME.password,
      newPassword: 'Acme-pass-2',
    });
    await expect(pat.api.profile.get({})).resolves.toMatchObject({ fullName: 'Pat everywhere' });

    await pat.api.auth.signOutEverywhere({});

    const again = t.server.browser();

    await again.api.auth.signIn({ ...PAT_ACME, password: 'Acme-pass-2' });
    await expect(again.api.profile.get({})).resolves.toMatchObject({
      fullName: 'Pat everywhere',
    });
    expect(await accountCount()).toBe(1);

    await again.api.auth.changePassword({
      currentPassword: 'Acme-pass-2',
      newPassword: PAT_ACME.password,
    });
  });

  it('keeps every account to its own transaction under row level security', async () => {
    await (await t.patAtAcme()).api.profile.get({});
    await (await t.patAtGlobex()).api.profile.get({});

    const ids = (await adminDb().select({ id: accounts.id }).from(accounts)).map((row) => row.id);
    const [mine = '', theirs = ''] = ids;

    expect(ids).toHaveLength(2);

    const visible = () =>
      // An organisation's transaction sees no account; an account's sees only itself.
      Promise.all([
        withOrg(t.ids.acme, (tx) => tx.select({ id: accounts.id }).from(accounts)),
        withAccount(mine, (tx) => tx.select({ id: accounts.id }).from(accounts)),
        withAccount(mine, (tx) => tx.select({ id: accountEvents.id }).from(accountEvents)),
      ]);

    const [inOrg, inAccount, events] = await visible();

    expect(inOrg).toEqual([]);
    expect(inAccount).toEqual([{ id: mine }]);
    expect(events.length).toBeGreaterThan(0);

    await expect(
      withAccount(mine, (tx) =>
        tx
          .update(accounts)
          .set({ fullName: 'not mine' })
          .where(eq(accounts.id, theirs))
          .returning(),
      ),
    ).resolves.toEqual([]);
    expect(
      await dbError(withAccount(mine, (tx) => tx.insert(accounts).values({ id: 'someone-else' }))),
    ).toMatch(/row-level security/);
    await expect(withAccount(mine, () => withOrg(t.ids.acme, async () => 1))).rejects.toThrow(
      /inside the scope of account/,
    );
    await expect(
      withSystem('test', () => withAccount(mine, () => withSystem('escape', async () => 1))),
    ).rejects.toThrow(/inside the scope of account/);
    expect(
      await dbError(withAccount(mine, (tx) => tx.update(accountEvents).set({ metadata: {} }))),
    ).toMatch(/append-only/);

    const tables = ['core_account_events', 'core_account_members', 'core_accounts'];

    const forced = await adminDb().execute<{ relname: string; on: boolean }>(sql`
      select relname, relrowsecurity and relforcerowsecurity as on from pg_class
      where relname = any(string_to_array(${tables.join(',')}, ',')) order by relname`);

    expect(forced.rows).toEqual(tables.map((relname) => ({ relname, on: true })));
  });
});
