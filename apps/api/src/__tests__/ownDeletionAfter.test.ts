import { newId, organizations, users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { passWhileClosed } from './closing.fixture';
import { adminDb, useTestDatabase } from './db';
import { rowOf, useOwners } from './ownDeletion.fixture';
import { signUp } from './people';
import { settle } from './settle';

describe('a workspace its owner deleted', { timeout: 120_000 }, () => {
  useTestDatabase();

  const { t, who, sent, mail, memberOf, nara, remove, restore } = useOwners();

  it('writes to each owner in the language they picked', async () => {
    const owner = await nara();
    const { orgId } = owner;

    await memberOf(orgId, who.bold, 'owner');
    await owner.api.personal.update({ language: 'mn' });
    await allWorkspaces.setStatus(orgId, 'suspended', { reason: 'Unpaid' });
    await remove(owner, orgId);

    expect(await mail()).toEqual([
      `${who.bold}: Lake House is closed`,
      `${who.bold}: Nara deleted Lake House`,
      `${who.nara}: Lake House хаагдлаа`,
      `${who.nara}: Nara “Lake House” ажлын орчныг устгалаа`,
    ]);
  });

  it('leaves what the server deleted to the server', async () => {
    const owner = await nara();
    const { orgId } = owner;

    await allWorkspaces.setStatus(orgId, 'suspended', { reason: 'Sent spam' });
    await allWorkspaces.remove(orgId);

    expect((await owner.api.personal.get({})).deleted).toMatchObject([
      { orgId, owned: { deletedBy: null, restorable: false, reason: 'Sent spam' } },
    ]);
    await expect(restore(owner, orgId)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect((await allWorkspaces.get(orgId))?.deletedBy).toBeNull();
    expect(await mail()).toContain(`${who.nara}: Lake House was deleted`);
    expect(sent().at(-1)?.text).not.toContain('/profile/workspaces');

    // One its owner deleted becomes the server's when the server deletes it too.
    await allWorkspaces.restore(orgId);
    await remove(owner, orgId);

    const purgeAt = (await rowOf(orgId))?.purgeAt;

    await allWorkspaces.remove(orgId, { now: false, reason: 'Sent more spam' });
    await expect(restore(owner, orgId)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect((await rowOf(orgId))?.purgeAt).toEqual(purgeAt);

    // Why, in the mail and on their list; restoring closes it for the reason it had before.
    await settle();
    expect(sent().filter(({ text }) => text.includes('Sent more spam'))).toMatchObject([
      { to: who.nara, subject: 'Lake House was deleted' },
    ]);
    expect((await owner.api.personal.get({})).deleted).toMatchObject([
      { orgId, owned: { reason: 'Sent more spam' } },
    ]);
    expect(await allWorkspaces.get(orgId)).toMatchObject({
      closedReason: 'Sent spam',
      deletedReason: 'Sent more spam',
    });
    await allWorkspaces.restore(orgId);
    expect(await allWorkspaces.get(orgId)).toMatchObject({
      closedReason: 'Sent spam',
      deletedReason: null,
    });
  });

  it('is there for the owner of a paused one, and pauses it again when it is back', async () => {
    const owner = await nara();
    const { orgId } = owner;

    await allWorkspaces.setStatus(orgId, 'suspended', { reason: 'Unpaid' });

    expect(await owner.api.personal.deletion({ organizationId: orgId })).toMatchObject({
      open: false,
    });

    await remove(owner, orgId);
    await restore(owner, orgId);
    expect(await allWorkspaces.get(orgId)).toMatchObject({
      status: 'suspended',
      closedReason: 'Unpaid',
      deletedAt: null,
    });
  });

  it('holds its invitations meanwhile', async () => {
    const owner = await nara();
    const { orgId } = owner;
    const guest = t.server.browser();

    await signUp(guest.api, { email: who.eve, fullName: 'Eve' });
    await owner.inOrg(orgId).users.invite({ email: who.eve });
    expect(await guest.api.personal.invitations({})).toHaveLength(1);

    await remove(owner, orgId);
    expect(await guest.api.personal.invitations({})).toEqual([]);
    await expect(
      guest.api.personal.acceptInvitation({ organizationId: orgId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Ten days pass, more than an invitation lasts.
    await passWhileClosed(orgId, 240);
    expect(await guest.api.personal.invitations({})).toEqual([]);

    await restore(owner, orgId);
    expect(await guest.api.personal.invitations({})).toHaveLength(1);
    await guest.api.personal.acceptInvitation({ organizationId: orgId });
  });

  it('can’t be brought back once its time is over, and is gone everywhere then', async () => {
    const owner = await nara();
    const { orgId } = owner;

    // Brought back once before: only its last deletion counts.
    await remove(owner, orgId);
    await restore(owner, orgId);
    await remove(owner, orgId);
    await adminDb()
      .update(organizations)
      .set({ purgeAt: sql`now()` })
      .where(eq(organizations.id, orgId));

    expect((await owner.api.personal.get({})).deleted).toEqual([]);
    await expect(restore(owner, orgId)).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Its own job, not everything else that waits.
    await adminDb().execute(sql`
      update core_queue.job set start_after = now()
      where name = 'saas.workspace.delete' and data->>'orgId' = ${orgId}`);
    await settle();
    expect(await rowOf(orgId)).toBeUndefined();
    // Their own activity still says what they did.
    expect((await owner.api.personal.activity({})).map(({ action }) => action)).toContain(
      'account.workspace_deleted',
    );
  });

  it('is found by an owner whose first sign-in is after it was deleted', async () => {
    const owner = await nara();
    const { orgId } = owner;

    await adminDb().insert(users).values({
      id: newId(),
      orgId,
      email: who.bold,
      role: 'owner',
      status: 'active',
    });
    await remove(owner, orgId);

    const bold = t.server.browser();

    await signUp(bold.api, { email: who.bold, fullName: 'Bold' });
    expect((await bold.api.personal.get({})).deleted).toMatchObject([
      { orgId, owned: { restorable: true } },
    ]);
    await restore(bold, orgId);
    expect((await bold.api.personal.get({})).organizations).toMatchObject([{ orgId }]);
  });
});
