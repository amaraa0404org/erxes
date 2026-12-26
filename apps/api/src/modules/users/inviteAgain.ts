import { apiKeys, caller, type Db, users } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { can } from '~/http/access';
import { fail } from '~/http/errors';
import { oneRow } from '~/lib/rows';
import type { Place } from '~/modules/people/places';
import { assertNotAbove } from '~/modules/roles/roles.service';
import { memberLabel, NO_CREDENTIALS, type UserRow } from './userRows';

/** After this many noes a workspace can't ask the person any more; joining starts the count anew. */
const DECLINES_MAX = 3;

/** Whether the person declined as often as a workspace may ask. */
export const hasRefused = (members: Pick<UserRow, 'invitationDeclines'>[]) =>
  members.reduce((sum, { invitationDeclines }) => sum + invitationDeclines, 0) >= DECLINES_MAX;

/** The answer when these people, named as the caller knows them, declined for good. */
export const refusedBy = (names: string[]) =>
  fail('LIMIT_EXCEEDED', `Declined ${DECLINES_MAX} times already: ${names.join(', ')}`);

/** Whoever was on the team comes back only by those who could activate them. */
const assertMayBringBack = async (tx: Db, member: UserRow) => {
  const me = caller('user');

  if (!can(me, 'team.manage')) {
    throw fail(
      'NOT_ALLOWED',
      `${memberLabel(member)} was on the team before: ask someone who manages the team to invite them`,
      { permission: 'team.manage' },
    );
  }

  if (member.role === 'owner' && me.role !== 'owner') {
    throw fail('OWNER_ONLY', 'Only an owner can invite a former owner');
  }

  await assertNotAbove(tx, member.role);
};

/**
 * The member to invite again, for someone none of whose places is taken: their invitation ran out,
 * they declined it, or they left or were removed.
 */
export const memberBefore = async (tx: Db, [place]: Place[]) => {
  if (!place) return null;

  const { member } = place;
  const hasDeclined = !member.canSignIn && member.invitationDeclines > 0;

  if (member.status !== 'invited' && !hasDeclined) await assertMayBringBack(tx, member);

  return member;
};

/** Invites a member again as if they were new: what let them in before is gone, their records stay. */
export const reviveMember = async (
  tx: Db,
  id: string,
  values: Partial<typeof users.$inferInsert>,
) => {
  await tx.delete(apiKeys).where(eq(apiKeys.userId, id));

  return oneRow(
    await tx
      .update(users)
      .set({
        ...NO_CREDENTIALS,
        ...values,
        canSignIn: true,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: sql`now()`,
      })
      .where(eq(users.id, id))
      .returning(),
  );
};
