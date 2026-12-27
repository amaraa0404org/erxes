import { files, newId, workspaceOverrides } from '@erxes/core-db';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { rowOf, useOwners } from './ownDeletion.fixture';
import { useTwoOrgs } from './support';

const DAY = 24 * 3600 * 1000;
const MB = 1024 * 1024;

const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();

describe('the rules a server goes by', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const upload = () =>
    t
      .member()
      .files.createUpload({ name: 'photo.png', contentType: 'image/png', size: 600 * 1024 });

  const full = {
    code: 'LIMIT_EXCEEDED',
    message: "This workspace's files can take up to 100 MB: delete some first",
  };

  const more = {
    limitMb: 2048,
    reason: 'Moving from the old system',
    expiresAt: inDays(7),
    grantedBy: 'bat@erxes.test',
  };

  it('follow the server’s settings until somebody sets them', async () => {
    expect(await allWorkspaces.rules()).toEqual({
      storageLimitMb: null,
      workspacesPerPerson: config.auth.workspacesPerPerson,
      unpaidGraceDays: 7,
      deleteRestoreDays: 30,
    });
  });

  it('change only what is given, within their bounds', async () => {
    await allWorkspaces.setRules({ deleteRestoreDays: 10 });

    expect(await allWorkspaces.setRules({ unpaidGraceDays: 0 })).toEqual({
      storageLimitMb: null,
      workspacesPerPerson: config.auth.workspacesPerPerson,
      unpaidGraceDays: 0,
      deleteRestoreDays: 10,
    });

    await Promise.all(
      [
        { storageLimitMb: 99 },
        { workspacesPerPerson: 0 },
        { workspacesPerPerson: 101 },
        { unpaidGraceDays: 91 },
        { deleteRestoreDays: 0 },
        { deleteRestoreDays: 366 },
      ].map((wrong) =>
        expect(allWorkspaces.setRules(wrong)).rejects.toMatchObject({ code: 'INVALID_INPUT' }),
      ),
    );

    expect(await allWorkspaces.rules()).toMatchObject({
      unpaidGraceDays: 0,
      deleteRestoreDays: 10,
    });
  });

  it('say how much the files of each workspace may take', async () => {
    await adminDb()
      .insert(files)
      .values({
        id: newId(),
        orgId: t.ids.org,
        key: newId(),
        name: 'archive.zip',
        contentType: 'application/zip',
        size: 100 * MB - 1024,
        status: 'ready',
        actorType: 'user',
      });
    expect((await upload()).file.status).toBe('pending');

    await allWorkspaces.setRules({ storageLimitMb: 100 });

    await expect(upload()).rejects.toMatchObject(full);
    expect(await allWorkspaces.details(t.ids.org)).toMatchObject({
      storageLimit: 100 * MB,
      storageOverride: null,
    });
  });

  it('are raised for one workspace until a day', async () => {
    await allWorkspaces.setStorageOverride(t.ids.org, more);

    expect((await upload()).file.status).toBe('pending');
    expect(await allWorkspaces.details(t.ids.org)).toMatchObject({
      storageLimit: 2048 * MB,
      storageOverride: more,
    });
    expect(await allWorkspaces.details(t.ids.otherOrg)).toMatchObject({
      storageLimit: 100 * MB,
      storageOverride: null,
    });
    expect(await allWorkspaces.listStorageOverrides()).toEqual([
      { orgId: t.ids.org, name: 'Acme', subdomain: 'acme', ...more },
    ]);

    // Past its day, the rule everybody has is the rule again.
    await adminDb()
      .update(workspaceOverrides)
      .set({ expiresAt: new Date(Date.now() - 1000) });

    await expect(upload()).rejects.toMatchObject(full);
    expect(await allWorkspaces.listStorageOverrides()).toEqual([]);
    expect(await allWorkspaces.details(t.ids.org)).toMatchObject({
      storageLimit: 100 * MB,
      storageOverride: null,
    });
  });

  it('list overrides by the day they end, and write each change down', async () => {
    await allWorkspaces.setStorageOverride(t.ids.otherOrg, { ...more, expiresAt: inDays(3) });
    await allWorkspaces.setStorageOverride(t.ids.org, more);

    expect((await allWorkspaces.listStorageOverrides()).map((row) => row.name)).toEqual([
      'Globex',
      'Acme',
    ]);

    await allWorkspaces.clearStorageOverride(t.ids.org);
    // Nothing left to clear: nothing to write down either.
    await allWorkspaces.clearStorageOverride(t.ids.org);

    expect((await allWorkspaces.listStorageOverrides()).map((row) => row.name)).toEqual(['Globex']);
    await expect(upload()).rejects.toMatchObject(full);

    const { data } = await t
      .owner()
      .audit.list({ action: 'organization.storage_override_changed' });

    // Set, set again after it ran out, and cleared: the newest first.
    expect(data).toHaveLength(3);
    expect(data[0]).toMatchObject({
      actorType: 'system',
      changes: {
        storageLimitMb: [2048, null],
        reason: ['Moving from the old system', null],
      },
    });
  });

  it('refuse an override with no end ahead, too little room, no reason or no workspace', async () => {
    await Promise.all(
      [{ limitMb: 99 }, { reason: '  ' }, { expiresAt: inDays(-1) }, { grantedBy: '' }].map(
        (wrong) =>
          expect(
            allWorkspaces.setStorageOverride(t.ids.org, { ...more, ...wrong }),
          ).rejects.toMatchObject({ code: 'INVALID_INPUT' }),
      ),
    );
    await expect(allWorkspaces.setStorageOverride('nobody', more)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('never limit a server that has no limit, override or not', async () => {
    await allWorkspaces.setRules({ storageLimitMb: null });

    expect((await upload()).file.status).toBe('pending');
    // Globex still has an override: it must not become its limit.
    expect(await allWorkspaces.details(t.ids.otherOrg)).toMatchObject({ storageLimit: null });
  });
});

describe('the rules, for people and their workspaces', { timeout: 120_000 }, () => {
  useTestDatabase();

  const { who, nara, remove } = useOwners();

  it('say how many workspaces a person may own', async () => {
    await allWorkspaces.setRules({ workspacesPerPerson: 1 });

    const owner = await nara();

    expect(who.nara).toBe(owner.email);
    await expect(owner.api.personal.create({ name: 'Second' })).rejects.toMatchObject({
      code: 'LIMIT_EXCEEDED',
      message: 'You can own up to 1 workspaces',
    });

    await allWorkspaces.setRules({ workspacesPerPerson: 2 });

    await expect(owner.api.personal.create({ name: 'Second' })).resolves.toHaveProperty('orgId');
  });

  it('say how long a deleted workspace can come back', async () => {
    await allWorkspaces.setRules({ deleteRestoreDays: 5 });

    const owner = await nara();
    const shown = await owner.api.personal.deletion({ organizationId: owner.orgId });

    await remove(owner, owner.orgId);

    const org = await rowOf(owner.orgId);
    const end = org?.purgeAt ?? new Date(0);
    const days = (end.getTime() - (org?.deletedAt?.getTime() ?? 0)) / DAY;

    expect(end.toISOString()).toBe(shown.purgeAt);
    expect(days).toBeGreaterThanOrEqual(5);
    expect(days).toBeLessThan(6.1);
  });
});
