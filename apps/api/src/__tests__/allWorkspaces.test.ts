import {
  auditCheckpoints,
  auditLogs,
  files,
  newId,
  organizations,
  paymentInvoices,
  users,
  withOrg,
} from '@erxes/core-db';
import { eq, sql, type SQL } from 'drizzle-orm';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { signAuditCheckpoints } from '~/modules/audit/checkpoints';
import { loggedEmails } from '~/modules/email/email';
import { localPath } from '~/modules/files/diskStorage';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { setUpHr } from './hrPlugin';
import { makeDue, settle } from './settle';
import { useTwoOrgs } from './support';

const DAY = 24 * 3600 * 1000;

const names = async (search: string) =>
  (await allWorkspaces.list({ search })).rows.map((row) => row.name);

const shown = async (show: 'active' | 'closed' | 'deleted') =>
  (await allWorkspaces.list({ show })).rows.map((row) => row.name);

const told = () => loggedEmails.map(({ to, subject }) => `${to}: ${subject}`);

const rows = async (query: SQL) => (await adminDb().execute(query)).rows.length;

/** What is left of an organisation, read as the owner (no row level security). */
const leftOf = async (orgId: string) => ({
  organization: await rows(
    sql`select 1 from ${organizations} where ${organizations.id} = ${orgId}`,
  ),
  users: await rows(sql`select 1 from ${users} where ${users.orgId} = ${orgId}`),
  audit: await rows(sql`select 1 from ${auditLogs} where ${auditLogs.orgId} = ${orgId}`),
  checkpoints: await rows(
    sql`select 1 from ${auditCheckpoints} where ${auditCheckpoints.orgId} = ${orgId}`,
  ),
  invoices: await rows(
    sql`select 1 from ${paymentInvoices} where ${paymentInvoices.orgId} = ${orgId}`,
  ),
  employees: await rows(sql`select 1 from hr_employees where org_id = ${orgId}`),
  dataSchema: await rows(sql`select 1 from pg_namespace where nspname = ${`data_${orgId}`}`),
});

describe('every workspace, as an extension manages them', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  it('lists them by page, and finds one by its name, address or owner', async () => {
    const { orgId } = await allWorkspaces.create({
      name: '100% Goods',
      subdomain: 'goods',
      owner: { email: 'dana@shop.test', fullName: 'Dana' },
    });

    expect(await allWorkspaces.get(orgId)).toMatchObject({
      orgId,
      name: '100% Goods',
      subdomain: 'goods',
      status: 'active',
      ownerEmail: 'dana@shop.test',
      people: 1,
      timezone: 'UTC',
      deletedAt: null,
      purgeAt: null,
    });

    // Neither who was turned off, nor who hasn't come yet: not among its people, nor its owner.
    const early = { orgId, role: 'owner', createdAt: new Date(0) } as const;

    await adminDb()
      .insert(users)
      .values([
        { ...early, id: newId(), email: 'gone@shop.test', status: 'disabled' },
        { ...early, id: newId(), email: 'asked@shop.test', status: 'invited' },
      ]);
    expect(await allWorkspaces.get(orgId)).toMatchObject({
      people: 1,
      ownerEmail: 'dana@shop.test',
    });
    expect((await allWorkspaces.details(orgId))?.owners).toMatchObject([
      { name: 'Dana', email: 'dana@shop.test' },
    ]);
    expect(await allWorkspaces.get(t.ids.org)).toMatchObject({ people: 2 });
    expect(await allWorkspaces.get('nobody')).toBeNull();

    expect(await names('good')).toEqual(['100% Goods']);
    expect(await names('DANA@shop')).toEqual(['100% Goods']);
    expect(await names(' globex ')).toEqual(['Globex']);
    expect(await names(t.ids.org)).toEqual(['Acme']);
    // Not a wildcard, and any member's email leads there.
    expect(await names('%')).toEqual(['100% Goods']);
    expect(await names('member@acme.mn')).toEqual(['Acme']);

    const first = await allWorkspaces.list({ limit: 2 });
    const second = await allWorkspaces.list({ limit: 2, after: first.next });

    expect(first.rows).toHaveLength(2);
    expect(second.next).toBeNull();
    // How many there are, on every page.
    expect([first.total, second.total]).toEqual([3, 3]);
    expect((await allWorkspaces.list({ search: 'good', limit: 1 })).total).toBe(1);
    // By name, across pages.
    expect([...first.rows, ...second.rows].map((row) => row.name)).toEqual([
      '100% Goods',
      'Acme',
      'Globex',
    ]);
  });

  it('lists the open, the closed and the deleted ones apart', async () => {
    const { orgId } = await allWorkspaces.create({
      name: 'Zoo',
      owner: { email: 'zoe@zoo.test' },
    });

    expect(await shown('active')).toEqual(['100% Goods', 'Acme', 'Globex', 'Zoo']);

    await allWorkspaces.setStatus(orgId, 'suspended', { reason: 'Unpaid since May' });
    expect(await shown('active')).toEqual(['100% Goods', 'Acme', 'Globex']);
    expect(await shown('closed')).toEqual(['Zoo']);

    await allWorkspaces.remove(orgId);
    expect(await shown('closed')).toEqual([]);
    expect(await shown('deleted')).toEqual(['Zoo']);
  });

  it('makes one without an address, and refuses one that is taken', async () => {
    const owner = { email: 'eve@shop.test' };

    const { orgId } = await allWorkspaces.create({ name: 'Plain', owner });

    expect((await allWorkspaces.get(orgId))?.subdomain).toMatch(/^org-/);
    await expect(
      allWorkspaces.create({ name: 'Copy', subdomain: 'acme', owner }),
    ).rejects.toMatchObject({ code: 'TAKEN' });
  });

  it('closes and opens one: its owners read why by email, on its page and in the audit log', async () => {
    const reason = 'The invoice of May is unpaid.\n\nWrite to billing@shop.test.';

    await settle();
    loggedEmails.length = 0;
    await allWorkspaces.setStatus(t.ids.org, 'suspended', { reason });
    await allWorkspaces.setStatus(t.ids.org, 'suspended', { reason });
    // Its owners get their email while it is closed, and once.
    await settle();
    expect(told()).toEqual(['owner@acme.mn: Acme is closed']);
    expect(loggedEmails[0]?.text).toContain('Write to billing@shop.test.');

    expect(await t.owner().saas.plan({})).toMatchObject({ closedReason: reason });
    // Whoever doesn't own it sees whom to ask.
    expect(await t.owner().saas.plan({})).toMatchObject({ owners: [] });
    expect(await t.member().saas.plan({})).toMatchObject({
      organizationStatus: 'suspended',
      closedReason: null,
      owners: [{ id: t.ids.owner, email: 'owner@acme.mn', fullName: null, avatarUrl: null }],
    });

    expect(await allWorkspaces.get(t.ids.org)).toMatchObject({
      status: 'suspended',
      closedReason: reason,
    });
    await expect(t.owner().customers.list({})).rejects.toMatchObject({
      code: 'ORGANIZATION_DISABLED',
    });
    await expect(t.other().customers.list({})).resolves.toMatchObject({ totalCount: 0 });

    await allWorkspaces.setStatus(t.ids.org, 'active');
    await settle();
    expect(told()).toEqual(['owner@acme.mn: Acme is closed', 'owner@acme.mn: Acme is open again']);
    expect(await t.member().saas.plan({})).toMatchObject({ owners: [] });
    expect(await allWorkspaces.get(t.ids.org)).toMatchObject({ closedReason: null });

    const { data } = await t.owner().audit.list({ action: 'organization.status_changed' });

    expect(data.map((entry) => entry.changes)).toEqual([
      { status: ['suspended', 'active'], reason: [reason, null] },
      { status: ['active', 'suspended'], reason: [null, reason] },
    ]);
    await expect(allWorkspaces.setStatus('nobody', 'active')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('closes none without a word why', async () => {
    for (const reason of ['', ' \n '])
      await expect(
        allWorkspaces.setStatus(t.ids.org, 'suspended', { reason }),
      ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    expect(await allWorkspaces.get(t.ids.org)).toMatchObject({ status: 'active' });
  });

  it('keeps one closed that was closed before it was deleted and restored', async () => {
    loggedEmails.length = 0;
    await allWorkspaces.setStatus(t.ids.org, 'suspended', { reason: 'Unpaid' });
    await allWorkspaces.remove(t.ids.org);
    // Asked twice: told once.
    await allWorkspaces.remove(t.ids.org);
    await allWorkspaces.restore(t.ids.org);

    expect(await allWorkspaces.get(t.ids.org)).toMatchObject({
      status: 'suspended',
      closedReason: 'Unpaid',
      deletedAt: null,
    });
    await allWorkspaces.setStatus(t.ids.org, 'active');
    await expect(t.owner().customers.list({})).resolves.toMatchObject({ totalCount: 0 });
    await settle();
    expect(told().toSorted()).toEqual([
      'owner@acme.mn: Acme is closed',
      'owner@acme.mn: Acme is open again',
      'owner@acme.mn: Acme was deleted',
      'owner@acme.mn: Acme was restored',
    ]);
    expect(loggedEmails.find(({ subject }) => subject === 'Acme was restored')?.text).toContain(
      'It is still closed. Unpaid',
    );
  });
});

describe('removing a workspace', { timeout: 300_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  let fileKey = '';

  it('has plugin data, a paid invoice, a data extension schema and a stored file', async () => {
    // An invoice holds on to its gateway without a cascade: it must go before the gateway does.
    await t.owner().integrations.connect({ key: 'test', name: 'Test', keys: {} });

    const invoice = await t.hr().payments.createInvoice({
      amount: 1000,
      description: 'Order #1',
      referenceType: 'order',
      referenceId: 'o1',
    });

    expect(await t.owner().payments.payTestInvoice({ id: invoice.id })).toMatchObject({
      status: 'paid',
    });

    await setUpHr(t);
    await withOrg(t.ids.org, (tx) => tx.execute(sql`select core_data_scope_schema()`));

    const bytes = Buffer.from('payroll for march');

    const started = await t.owner().files.createUpload({
      name: 'payroll.txt',
      contentType: 'text/plain',
      size: bytes.length,
    });

    const put = await fetch(t.url(started.upload.url), {
      method: 'PUT',
      headers: started.upload.headers,
      body: bytes,
    });

    expect(put.ok).toBe(true);
    await t.owner().files.complete({ id: started.file.id });

    const [file] = await adminDb()
      .select({ key: files.key })
      .from(files)
      .where(eq(files.id, started.file.id));

    fileKey = file?.key ?? '';
    expect(existsSync(localPath(fileKey))).toBe(true);

    await withOrg(t.ids.org, (tx) => signAuditCheckpoints(tx));

    const before = await leftOf(t.ids.org);

    expect(before).toMatchObject({
      organization: 1,
      checkpoints: 1,
      employees: 1,
      invoices: 1,
      dataSchema: 1,
    });
    expect(before.audit).toBeGreaterThan(0);
  });

  it('locks everyone out at once and keeps everything for 30 days', async () => {
    await allWorkspaces.remove(t.ids.org);

    const row = await allWorkspaces.get(t.ids.org);

    expect(row?.status).toBe('inactive');

    const kept = Date.parse(row?.purgeAt ?? '') - Date.parse(row?.deletedAt ?? '');

    // To the end of its last day.
    expect(kept).toBeGreaterThanOrEqual(30 * DAY);
    expect(kept).toBeLessThan(31 * DAY);
    await expect(t.owner().customers.list({})).rejects.toMatchObject({
      code: 'ORGANIZATION_DISABLED',
    });
    // Only a restore opens it again.
    await expect(allWorkspaces.setStatus(t.ids.org, 'active')).rejects.toMatchObject({
      status: 409,
      code: 'WORKSPACE_DELETED',
    });

    // Its job waits for the window; run early, it still removes nothing.
    await makeDue();
    await settle();

    expect(await leftOf(t.ids.org)).toMatchObject({ organization: 1, employees: 1, invoices: 1 });
    expect(existsSync(localPath(fileKey))).toBe(true);
  });

  it('opens again as it was when restored within the window', async () => {
    await allWorkspaces.restore(t.ids.org);

    expect((await t.owner().customers.list({})).data).toBeInstanceOf(Array);
    expect(await allWorkspaces.get(t.ids.org)).toMatchObject({
      status: 'active',
      deletedAt: null,
      purgeAt: null,
    });
    // Restoring twice changes nothing, and says so.
    await expect(allWorkspaces.restore(t.ids.org)).rejects.toMatchObject({
      status: 409,
      code: 'WORKSPACE_CHANGED',
    });
  });

  it('goes at once with `now`: no restore, and its address is free', async () => {
    await allWorkspaces.remove(t.ids.org, { now: true });
    await expect(allWorkspaces.restore(t.ids.org)).rejects.toMatchObject({
      status: 409,
      code: 'RESTORE_TOO_LATE',
    });

    // A new workspace may take the address before the removal finishes.
    const again = await allWorkspaces.create({
      name: 'Acme again',
      subdomain: 'acme',
      owner: { email: 'owner@acme.mn' },
    });

    await settle();

    expect(await leftOf(t.ids.org)).toEqual({
      organization: 0,
      users: 0,
      audit: 0,
      checkpoints: 0,
      invoices: 0,
      employees: 0,
      dataSchema: 0,
    });
    expect(existsSync(localPath(fileKey))).toBe(false);

    // The others are as they were, the new one at the old address too.
    expect(await leftOf(t.ids.otherOrg)).toMatchObject({ organization: 1, users: 1, employees: 1 });
    expect((await t.other().customers.list({})).totalCount).toBe(0);
    expect(await allWorkspaces.get(again.orgId)).toMatchObject({ subdomain: 'acme', people: 1 });
    await expect(allWorkspaces.remove(t.ids.org)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(allWorkspaces.refreshPlan(t.ids.org)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
