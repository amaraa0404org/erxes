import {
  accountMembers,
  authTokens,
  type Db,
  organizations,
  runAs,
  users,
  withOrg,
} from '@erxes/core-db';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { lockOrganization } from '~/lib/locks';
import { recordAudit } from '../audit/audit.service';
import { asMember } from '../auth/account.service';
import { activateInvited } from '../auth/tokens.service';
import { notDeleted } from '../organizations/live';
import { requireOpenToPrograms } from '../plans/programs';
import { memberLabel, otherActiveOwners } from '../users/userRows';
import { invitedAs, liveInvitation } from './invitationList';
import { membershipsOf } from './membership';
import type { Person } from './session';
import { assertNotMember, settleIn } from './spaces';

/** The member `orgId` invited with the person's email, held until the answer is saved. */
const invitedMember = async (tx: Db, person: Person) => {
  const [member] = await tx
    .select(getTableColumns(users))
    .from(users)
    .innerJoin(organizations, and(eq(organizations.id, users.orgId), notDeleted))
    .where(invitedAs(person))
    .for('update', { of: users })
    .limit(1);

  if (!member) throw fail('NOT_FOUND', 'Invitation is no longer available');

  return member;
};

/** Accepts an invitation from Profile, without its link: the email is the person's own. */
export const acceptPendingInvitation = async (person: Person, orgId: string) => {
  await assertNotMember(person, orgId);
  // Whoever isn't invited learns nothing of the workspace.
  await withOrg(orgId, (tx) => invitedMember(tx, person));
  await requireOpenToPrograms(orgId);

  const userId = await withOrg(orgId, async (tx) => {
    const { id } = await invitedMember(tx, person);

    const [link] = await tx
      .select({ id: authTokens.id })
      .from(authTokens)
      .where(and(eq(authTokens.userId, id), liveInvitation))
      .limit(1);

    if (!link || !(await activateInvited(tx, id, { passwordHash: null, email: person.email }))) {
      throw fail('NOT_FOUND', 'Invitation has expired');
    }

    return id;
  });

  return settleIn(person, orgId, userId);
};

/**
 * Declines an invitation: its link stops working and the member it made is turned off, counting
 * the no.
 */
export const declinePendingInvitation = (person: Person, orgId: string) =>
  withOrg(orgId, async (tx) => {
    const member = await invitedMember(tx, person);

    await tx
      .update(authTokens)
      .set({ usedAt: sql`now()` })
      .where(and(eq(authTokens.userId, member.id), liveInvitation));
    await tx
      .update(users)
      .set({
        status: 'disabled',
        canSignIn: false,
        invitationDeclines: sql`${users.invitationDeclines} + 1`,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, member.id));
    await runAs(asMember(member), () =>
      recordAudit(tx, {
        action: 'user.invitation_declined',
        targetType: 'user',
        targetId: member.id,
        targetLabel: memberLabel(member),
      }),
    );
  });

/** Leaves a workspace: turns the person's own member off there. Its only owner can't. */
export const leaveWorkspace = async (person: Person, orgId: string) => {
  const [target] = await membershipsOf(person.accountId, orgId);

  if (!target) throw fail('NOT_FOUND', 'Membership unavailable');

  await withOrg(orgId, async (tx) => {
    await lockOrganization(tx);

    const [member] = await tx
      .select({ id: users.id, role: users.role, email: users.email })
      .from(users)
      .where(and(eq(users.id, target.userId), eq(users.status, 'active')))
      .limit(1);

    if (!member) throw fail('NOT_FOUND', 'Membership unavailable');

    if (member.role === 'owner' && (await otherActiveOwners(tx, member.id)) === 0) {
      throw fail(
        'LAST_OWNER',
        'Transfer ownership to another active owner before leaving this workspace',
      );
    }

    await tx
      .update(users)
      .set({
        status: 'disabled',
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, member.id));
    await tx.delete(accountMembers).where(eq(accountMembers.userId, member.id));
    await runAs(asMember(member), () =>
      recordAudit(tx, {
        action: 'user.left',
        targetType: 'user',
        targetId: member.id,
        targetLabel: member.email,
      }),
    );
  });
};
