import { accounts, auditLogs, organizations } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { extensionTools } from '~/extensions/tools';
import { inOrder } from '~/lib/sequence';
import { loggedEmails } from '~/modules/email/email';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { confirmByCode, verifyEmail } from './people';
import { settle } from './settle';
import { useWorkspaces } from './workspaces.fixture';

const { people } = extensionTools;

const reason = 'Sends spam. Write to us if this is wrong.';

const rowOf = async (orgId: string) =>
  (await adminDb().select().from(organizations).where(eq(organizations.id, orgId)))[0];

const auditOf = async (orgId: string) =>
  (await adminDb().select().from(auditLogs).where(eq(auditLogs.orgId, orgId)))
    .filter(({ action }) => action !== 'organization.created')
    .map(({ action, actorType }) => `${action} by ${actorType}`);

const deletedAtOf = async (orgId: string) => (await allWorkspaces.get(orgId))?.deletedAt;

/** What was emailed since `loggedEmails` was last emptied, once it has all gone out. */
const mail = async () => {
  await settle();

  return loggedEmails.map(({ to, subject }) => `${to}: ${subject}`).toSorted();
};

describe('every workspace of one person', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();

  // Owners delete their own only where people make their own.
  beforeEach(() => {
    config.auth.registration = true;
  });

  /** Somebody who owns a workspace of each name, signed in to their account. */
  const ownerOf = async (email: string, ...names: string[]) => {
    const ids: string[] = [];

    await inOrder(names, async (name) => {
      ids.push((await allWorkspaces.create({ name, owner: { email } })).orgId);
    });

    const browser = t.server.browser();

    await verifyEmail(browser.api, email);
    await browser.api.personal.get({});

    const [account] = await adminDb().select().from(accounts).where(eq(accounts.email, email));

    await settle();
    loggedEmails.length = 0;

    return { browser, accountId: account?.id ?? '', ids };
  };

  it('are told apart: open, closed and deleted, until they are removed', async () => {
    const email = 'kim@list.test';
    const { browser, accountId, ids } = await ownerOf(email, 'Ash', 'Birch', 'Cedar', 'Date');
    const [ash = '', birch = '', cedar = '', date = ''] = ids;

    await allWorkspaces.setStatus(birch, 'suspended', { reason });
    await allWorkspaces.remove(cedar);
    await confirmByCode(browser.api, email);
    await browser.inOrg(date).personal.deleteWorkspace({ organizationId: date, name: 'Date' });

    const [cedarGone, dateGone] = await Promise.all([deletedAtOf(cedar), deletedAtOf(date)]);

    expect([cedarGone, dateGone]).not.toContain(null);
    expect(await people.allWorkspacesOwnedBy(accountId)).toEqual([
      { orgId: ash, name: 'Ash', status: 'active', deletedAt: null, deletedBy: null },
      { orgId: birch, name: 'Birch', status: 'suspended', deletedAt: null, deletedBy: null },
      { orgId: cedar, name: 'Cedar', status: 'inactive', deletedAt: cedarGone, deletedBy: null },
      { orgId: date, name: 'Date', status: 'inactive', deletedAt: dateGone, deletedBy: email },
    ]);
    expect((await allWorkspaces.details(ash))?.owners).toMatchObject([{ accountId, email }]);

    // Its last day is over.
    await allWorkspaces.remove(cedar, { now: true });
    expect((await people.allWorkspacesOwnedBy(accountId)).map(({ name }) => name)).toEqual([
      'Ash',
      'Birch',
      'Date',
    ]);
    expect(await people.allWorkspacesOwnedBy('nobody')).toEqual([]);
  });

  it('closes several at once, and writes to each owner once, in their language', async () => {
    const email = 'lee@pause.test';
    const { browser, ids } = await ownerOf(email, 'Elm', 'Fir', 'Gum', 'Holly');
    const [elm = '', fir = '', gum = '', holly = ''] = ids;

    await browser.api.personal.update({ language: 'mn' });
    await allWorkspaces.setStatus(gum, 'suspended', { reason: 'Unpaid' });
    await allWorkspaces.remove(holly);
    await settle();
    loggedEmails.length = 0;

    const asked = [elm, fir, gum, holly, t.ids.initech, 'nobody', elm];
    const answer = await allWorkspaces.closeMany(asked, { action: 'pause', reason });

    expect(answer.changed.toSorted()).toEqual([elm, fir, t.ids.initech].toSorted());
    expect(answer.skipped.toSorted()).toEqual([gum, holly, 'nobody'].toSorted());
    expect(await mail()).toEqual([
      `${email}: Таны 2 ажлын орчин хаагдлаа`,
      'sam@initech.mn: Initech is closed',
    ]);

    const toLee = loggedEmails.find(({ to }) => to === email)?.text;

    expect(toLee).toContain(reason);
    expect(toLee).toContain('Elm');
    expect(toLee).toContain('Fir');
    expect(toLee).not.toContain('Gum');
    expect(await allWorkspaces.get(elm)).toMatchObject({
      status: 'suspended',
      closedReason: reason,
    });
    // The one that was closed keeps its own reason.
    expect(await allWorkspaces.get(gum)).toMatchObject({ closedReason: 'Unpaid' });
    expect(await auditOf(elm)).toEqual(['organization.status_changed by system']);
    expect(await auditOf(fir)).toEqual(['organization.status_changed by system']);
    await expect(browser.inOrg(elm).customers.list({})).rejects.toMatchObject({
      code: 'ORGANIZATION_DISABLED',
    });

    await allWorkspaces.setStatus(t.ids.initech, 'active');
  });

  it('deletes several at once, also what an owner deleted, with one email naming them', async () => {
    const email = 'max@delete.test';
    const { browser, ids } = await ownerOf(email, 'Ivy', 'Juniper', 'Kapok', 'Larch');
    const [ivy = '', juniper = '', kapok = '', larch = ''] = ids;

    await allWorkspaces.setStatus(juniper, 'suspended', { reason: 'Unpaid' });
    await allWorkspaces.remove(kapok, { now: false, reason: 'Said before' });
    await confirmByCode(browser.api, email);
    await browser.inOrg(larch).personal.deleteWorkspace({ organizationId: larch, name: 'Larch' });
    await settle();
    loggedEmails.length = 0;

    const answer = await allWorkspaces.closeMany(ids, { action: 'delete', reason });

    expect(answer.changed.toSorted()).toEqual([ivy, juniper, larch].toSorted());
    expect(answer.skipped).toEqual([kapok]);
    expect(await mail()).toEqual([`${email}: 3 of your workspaces were deleted`]);

    const { text } = loggedEmails[0] ?? {};

    expect(text).toContain(reason);
    expect(text).toMatch(/Ivy: gone for good on \w+ \d+, \d{4}\./);
    expect(text).toContain('Juniper: gone for good on');
    expect(text).toContain('Larch: gone for good on');
    expect(text).not.toContain('Kapok');

    // The server's now: its owner can't bring any of them back.
    for (const orgId of [ivy, juniper, larch])
      expect(await rowOf(orgId)).toMatchObject({ deletedBy: null, deletedReason: reason });

    expect(await rowOf(kapok)).toMatchObject({ deletedReason: 'Said before' });
    expect(await auditOf(ivy)).toEqual(['organization.deleted by system']);
    await expect(
      browser.api.personal.restoreWorkspace({ organizationId: larch }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('closes none without a word why', async () => {
    await expect(
      allWorkspaces.closeMany([t.ids.acme], { action: 'delete', reason: ' ' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await allWorkspaces.get(t.ids.acme)).toMatchObject({
      status: 'active',
      deletedAt: null,
    });
  });
});
