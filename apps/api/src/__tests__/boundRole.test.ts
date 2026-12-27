import {
  closeDb,
  configureDb,
  entitlements,
  files,
  organizations,
  runAs,
  system,
  type Transaction,
  withAccount,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { eq, isNotNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { updateAuditSettings } from '~/modules/audit/audit.service';
import { updateChatSettings } from '~/modules/chat/settings.service';
import { purgeDeletedFiles } from '~/modules/files/cleanup';
import { updateOrganization } from '~/modules/organizations/organizations.service';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { rowsWith } from './rowsWith';
import { settle } from './settle';
import { useTwoOrgs } from './support';

/** A stored file of the organisation, whose bytes are already gone. */
const addFile = (orgId: string) =>
  adminDb()
    .insert(files)
    .values({
      id: `f-${orgId}`,
      orgId,
      key: `${orgId}/2026/12/f${orgId}`,
      name: 'plan.txt',
      contentType: 'text/plain',
      size: 4,
      status: 'ready',
      actorType: 'system',
    });

/** Acts as `role` on each connection (the login itself, a superuser, without one). */
const actAs = async (role?: string) => {
  await closeDb();
  configureDb({ url: testDatabaseUrl(), role, poolMax: 5, applicationName: 'erxes-core-test' });
};

/**
 * Three workspaces: `ids.org`, which the tests act on; `ids.otherOrg`, deleted but within its
 * restore window; and one more that is open. Each has a file and a plan.
 */
const useThreeWorkspaces = () => {
  const t = useTwoOrgs();
  const open = { org: '' };

  beforeAll(async () => {
    const { orgId } = await allWorkspaces.create({ name: 'Zoo', owner: { email: 'zoe@zoo.test' } });

    open.org = orgId;

    for (const id of [t.ids.org, t.ids.otherOrg, orgId]) {
      await addFile(id);
      await allWorkspaces.setStatus(id, 'suspended', { reason: 'Unpaid' });
      await allWorkspaces.setStatus(id, 'active');
    }

    await allWorkspaces.remove(t.ids.otherOrg);
    await settle();
  });

  return { t, open };
};

describe('a role that row level security does not hold', { timeout: 120_000 }, () => {
  useTestDatabase();

  const { t } = useThreeWorkspaces();

  afterAll(() => actAs(TEST_RUNTIME_ROLE));

  it.each([
    ['the owner, a superuser', undefined],
    ['a role with BYPASSRLS', 'erxes_core_system'],
  ])('is refused before anything runs: %s', async (_, role) => {
    const { org, otherOrg } = t.ids;
    const before = await rowsWith('');
    const ran: string[] = [];

    const note = (name: string) => async (tx: Transaction) => {
      ran.push(name);
      await tx.execute(sql`update core_organizations set name = 'hit'`);
    };

    await actAs(role);

    const refused = [
      () => withOrg(org, note('org')),
      () => withSystem('test', note('system')),
      () => withAccount('someone', note('account')),
      () => allWorkspaces.remove(org),
      () => allWorkspaces.remove(org, { now: true }),
      () => allWorkspaces.setStatus(org, 'suspended', { reason: 'Unpaid' }),
      () => allWorkspaces.restore(otherOrg),
      () => allWorkspaces.create({ name: 'New', owner: { email: 'new@new.test' } }),
      () => purgeDeletedFiles(0, org),
    ];

    for (const work of refused) {
      await expect(work()).rejects.toThrow(/bypasses row level security.*DATA_ROLE/);
    }

    expect(ran).toEqual([]);
    expect(await rowsWith('')).toEqual(before);
  });
});

describe('closing, removing and reopening a workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  const { t, open } = useThreeWorkspaces();

  /** The other workspaces, every row of theirs with its contents. */
  const others = async () => [await rowsWith(t.ids.otherOrg), await rowsWith(open.org)];

  const organizationRows = async () => (await others()).map((rows) => rows.core_organizations);

  const mine = async () => {
    const [row] = await adminDb()
      .select({
        deleted: isNotNull(organizations.deletedAt),
        status: entitlements.orgStatus,
      })
      .from(organizations)
      .innerJoin(entitlements, eq(entitlements.orgId, organizations.id))
      .where(eq(organizations.id, t.ids.org));

    return row;
  };

  // Row level security stays on, with a policy that lets every row through: what a statement
  // reaches now, it names itself.
  beforeAll(async () => {
    for (const table of ['core_organizations', 'core_entitlements', 'core_files'])
      await adminDb().execute(
        sql.raw(`CREATE POLICY test_open ON ${table} USING (true) WITH CHECK (true)`),
      );
  });

  it('changes the settings of the one it names, retention too, which deletes later', async () => {
    const { org } = t.ids;
    const before = await organizationRows();

    await runAs(system('test'), () =>
      withOrg(org, async (tx) => {
        await updateAuditSettings(tx, { retentionDays: 1 });
        await updateChatSettings(tx, { retentionDays: 1 });
        await updateOrganization(tx, { name: 'Acme 2' });
      }),
    );
    await settle();

    expect(await allWorkspaces.get(org)).toMatchObject({ name: 'Acme 2' });
    expect(await organizationRows()).toEqual(before);
  });

  it('hits the one it names, even where the policies let every row through', async () => {
    const { org } = t.ids;
    const before = await others();

    expect(Object.keys(before[1] ?? {})).toEqual(
      expect.arrayContaining(['core_entitlements', 'core_files', 'core_organizations']),
    );

    await allWorkspaces.setStatus(org, 'suspended', { reason: 'Unpaid' });
    expect(await mine()).toEqual({ deleted: false, status: 'suspended' });
    expect(await others()).toEqual(before);

    await allWorkspaces.setStatus(org, 'active');
    expect(await others()).toEqual(before);

    await allWorkspaces.remove(org);
    expect(await mine()).toEqual({ deleted: true, status: 'inactive' });
    expect(await others()).toEqual(before);

    await allWorkspaces.restore(org);
    expect(await mine()).toEqual({ deleted: false, status: 'active' });
    expect(await others()).toEqual(before);

    await allWorkspaces.remove(org, { now: true });
    expect(await others()).toEqual(before);

    await settle();
    expect(await allWorkspaces.get(org)).toBeNull();
    expect(Object.keys(await rowsWith(org))).toEqual(['core_queue.job_common']);
    expect(await others()).toEqual(before);
  });

  it('changes nothing for one that is not there', async () => {
    const before = await rowsWith('');

    await expect(allWorkspaces.remove('nobody')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(allWorkspaces.restore('nobody')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(allWorkspaces.setStatus('nobody', 'active')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await rowsWith('')).toEqual(before);
  });
});
