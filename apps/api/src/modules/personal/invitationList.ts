import { authTokens, organizations, roles, users, withSystem } from '@erxes/core-db';
import { and, desc, eq, gt, isNull, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { openOrg } from '~/modules/plans/standing';
import type { Person } from './session';

type Invitee = Pick<Person, 'accountId' | 'email' | 'emailVerified'>;

const inviters = alias(users, 'inviters');

/** A live invitation: the member still invited, its link unused and in time. */
export const liveInvitation = and(
  eq(authTokens.purpose, 'invite'),
  isNull(authTokens.usedAt),
  gt(authTokens.expiresAt, sql`now()`),
);

/** The member an invitation to this person made, by their email once it is proved or their account. */
export const invitedAs = ({ accountId, email, emailVerified }: Invitee): SQL | undefined =>
  and(
    eq(users.status, 'invited'),
    eq(users.canSignIn, true),
    or(
      eq(users.invitedAccountId, accountId),
      emailVerified ? sql`lower(${users.email}) = ${email}` : undefined,
    ),
  );

/** Lists a person's active, unexpired workspace invitations; a closed workspace's wait unseen. */
export const invitationsFor = async (person: Invitee) => {
  const rows = await withSystem('pending personal invitations', (tx) =>
    tx
      .select({
        orgId: organizations.id,
        organization: organizations.name,
        logoUrl: organizations.logoUrl,
        role: roles.name,
        inviter: sql<string | null>`coalesce(nullif(${inviters.fullName}, ''), ${inviters.email})`,
        expiresAt: authTokens.expiresAt,
      })
      .from(users)
      .innerJoin(
        organizations,
        and(eq(organizations.id, users.orgId), isNull(organizations.deletedAt)),
      )
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .innerJoin(
        authTokens,
        and(eq(authTokens.orgId, users.orgId), eq(authTokens.userId, users.id), liveInvitation),
      )
      .leftJoin(inviters, and(eq(inviters.orgId, users.orgId), eq(inviters.id, users.invitedBy)))
      .where(and(invitedAs(person), openOrg(users)))
      .orderBy(desc(authTokens.expiresAt), desc(authTokens.id)),
  );

  // One per workspace, its latest link.
  return rows.filter(
    (row, index) => rows.findIndex((first) => first.orgId === row.orgId) === index,
  );
};
