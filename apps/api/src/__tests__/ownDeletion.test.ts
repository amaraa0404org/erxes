import { accountSessions, customers, entitlements, newId, users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { loggedEmails } from '~/modules/email/email';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { READ_CONTACTS } from './apiKeySupport';
import { adminDb, useTestDatabase } from './db';
import { rowOf, useOwners } from './ownDeletion.fixture';
import { confirmByCode } from './people';
import { eventsOf } from './workspaces.fixture';

const DAY = 24 * 3600 * 1000;

describe('an owner deletes their workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  const { t, who, sent, mail, memberOf, nara, remove, restore } = useOwners();

  it('shows what goes with it and the day it goes', async () => {
    const owner = await nara();

    expect(await owner.api.personal.deletion({ organizationId: owner.orgId })).toMatchObject({
      people: 1,
      alone: true,
    });

    await memberOf(owner.orgId, who.eve, 'member');
    await adminDb()
      .insert(customers)
      .values([1, 2, 3].map((n) => ({ id: newId(), orgId: owner.orgId, firstName: `C${n}` })));

    const shown = await owner.api.personal.deletion({ organizationId: owner.orgId });

    expect(shown).toMatchObject({
      name: 'Lake House',
      people: 2,
      contacts: { count: 3, capped: false },
      files: { count: 0, bytes: 0 },
      open: true,
      onlyOwner: true,
      alone: false,
    });
  });

  it.each(['Asia/Ulaanbaatar', 'America/New_York', 'UTC'])(
    'lasts until the day it says is over in %s, never under 30 days',
    async (timezone) => {
      const owner = await nara();
      const { orgId } = owner;

      await owner.inOrg(orgId).organizations.update({ timezone });

      const shown = await owner.api.personal.deletion({ organizationId: orgId });

      await remove(owner, orgId);

      const org = await rowOf(orgId);
      const end = org?.purgeAt ?? new Date(0);
      const days = (end.getTime() - (org?.deletedAt?.getTime() ?? 0)) / DAY;
      const clock = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, timeStyle: 'medium' });

      expect(end.toISOString()).toBe(shown.purgeAt);
      expect(clock.format(end)).toBe('23:59:59');
      expect(days).toBeGreaterThanOrEqual(30);
      expect(days).toBeLessThan(31.1);
    },
  );

  it('closes it for everybody, tells its owners and lets any of them bring it back', async () => {
    const owner = await nara();
    const { orgId } = owner;
    const bold = await memberOf(orgId, who.bold, 'owner');
    const eve = await memberOf(orgId, who.eve, 'member');

    await remove(owner, orgId, '  lake   HOUSE ');

    await expect(owner.inOrg(orgId).auth.me({})).rejects.toMatchObject({
      code: 'WORKSPACE_UNAVAILABLE',
    });
    expect(await owner.api.personal.get({})).toMatchObject({
      organizations: [],
      ownedWorkspaces: 0,
      deleted: [
        { orgId, name: 'Lake House', owned: { deletedBy: 'Nara', restorable: true, reason: null } },
      ],
    });
    // Its name is all another member learns.
    expect((await eve.api.personal.get({})).deleted).toEqual([
      { orgId, name: 'Lake House', logoUrl: null, owned: null },
    ]);
    expect((await allWorkspaces.get(orgId))?.deletedBy).toBe(who.nara);
    expect(await mail()).toEqual([
      `${who.bold}: Nara deleted Lake House`,
      `${who.nara}: Nara deleted Lake House`,
    ]);
    expect(sent().at(-1)?.text).toContain('/profile/workspaces');

    loggedEmails.length = 0;
    await restore(bold, orgId);

    expect(await rowOf(orgId)).toMatchObject({ deletedAt: null, purgeAt: null, deletedBy: null });
    expect(await owner.inOrg(orgId).auth.me({})).toMatchObject({ user: { role: 'owner' } });
    expect((await eve.api.personal.get({})).deleted).toEqual([]);
    // Who did it isn't told.
    expect(await mail()).toEqual([`${who.nara}: bold restored Lake House`]);

    const { data } = await owner.inOrg(orgId).audit.list({ action: 'organization.' });
    const said = data.map(({ action, actorId }) => [action, actorId === null]);

    expect(said).toContainEqual(['organization.deleted', false]);
    expect(said).toContainEqual(['organization.restored', false]);
    expect((await eventsOf('account.workspace_deleted'))[0]?.metadata).toMatchObject({
      workspace: 'Lake House',
    });
    expect(await eventsOf('account.workspace_restored')).toHaveLength(1);
  });

  it('is for owners only, by name, right after they proved it is them', async () => {
    const owner = await nara();
    const { orgId } = owner;
    const admin = await memberOf(orgId, who.eve, 'admin');

    await confirmByCode(admin.api, who.eve);
    await expect(remove(admin, orgId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(admin.api.personal.deletion({ organizationId: orgId })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    // Somebody else's: as if it weren't there.
    await expect(remove(owner, t.ids.globex, 'Globex')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(remove(owner, orgId, 'Lake')).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await adminDb()
      .update(accountSessions)
      .set({ confirmedAt: sql`now() - interval '11 minutes'` });
    await expect(remove(owner, orgId)).rejects.toMatchObject({ code: 'CONFIRM_FIRST' });

    config.auth.registration = false;
    await expect(remove(owner, orgId)).rejects.toMatchObject({ code: 'NOT_ENABLED' });
    config.auth.registration = true;

    expect(await rowOf(orgId)).toMatchObject({ deletedAt: null });

    // Deleted, it is no more an admin's to restore than to delete.
    await confirmByCode(owner.api, who.nara);
    await remove(owner, orgId);
    await expect(restore(admin, orgId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses keys and whoever acts for a member', async () => {
    const owner = await nara();
    const { orgId } = owner;
    const name = 'Lake House';

    const [me] = await adminDb().select().from(users).where(eq(users.orgId, orgId));

    const { key } = await owner
      .inOrg(orgId)
      .apiKeys.create({ ...READ_CONTACTS, name: 'Key', lifetimeDays: 30 });

    // A key, and the owner's own token as an app or an AI tool holds one.
    for (const caller of [key, { user: me?.id ?? '', org: orgId }]) {
      await expect(
        t.server.client(caller).personal.deleteWorkspace({ organizationId: orgId, name }),
      ).rejects.toMatchObject({ status: 401 });
    }

    expect(await rowOf(orgId)).toMatchObject({ deletedAt: null });
  });

  it('takes two owners at once: deleting twice is one deletion', async () => {
    const owner = await nara();
    const { orgId } = owner;
    const bold = await memberOf(orgId, who.bold, 'owner');

    await confirmByCode(bold.api, who.bold);
    await Promise.all([remove(owner, orgId), remove(bold, orgId)]);

    expect((await mail()).filter((line) => line.includes('deleted'))).toHaveLength(2);
    expect(await eventsOf('account.workspace_deleted')).toHaveLength(1);

    // One deletes while the other restores: either is last, and its state is whole.
    await Promise.all([restore(owner, orgId), remove(bold, orgId)]);

    const org = await rowOf(orgId);

    const [standing] = await adminDb()
      .select()
      .from(entitlements)
      .where(eq(entitlements.orgId, orgId));

    expect([org?.purgeAt === null, org?.deletedBy === null]).toEqual(
      org?.deletedAt ? [false, false] : [true, true],
    );
    expect(standing?.orgStatus).toBe(org?.deletedAt ? 'inactive' : 'active');
  });

  it('gives its place back, and takes a free one to come back', async () => {
    const owner = await nara();
    const { orgId, api } = owner;

    await remove(owner, orgId);

    const [first] = await Promise.all(['One', 'Two'].map((name) => api.personal.create({ name })));

    // One place left, for the deleted one or a new one.
    const both = await Promise.allSettled([
      restore(owner, orgId),
      api.personal.create({ name: 'Three' }),
    ]);

    expect(both.map(({ status }) => status).toSorted()).toEqual(['fulfilled', 'rejected']);
    expect(await api.personal.get({})).toMatchObject({ ownedWorkspaces: 3, workspaceLimit: 3 });

    // Whichever took it, from here it is the new one.
    if ((await rowOf(orgId))?.deletedAt === null) {
      await remove(owner, orgId);
      await api.personal.create({ name: 'Three' });
    }

    await expect(restore(owner, orgId)).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
    await remove(owner, first?.orgId ?? '', 'One');
    await restore(owner, orgId);
    expect(await rowOf(orgId)).toMatchObject({ deletedAt: null });
  });
});
