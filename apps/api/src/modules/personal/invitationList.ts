import { authTokens, organizations, users, withOrg, withSystem } from '@erxes/core-db';
import { and, desc, eq, gt, isNull, type SQL, sql } from 'drizzle-orm';

/** A live invitation: the member still invited, its link unused and in time. */
export const liveInvitation = and(
  eq(authTokens.purpose, 'invite'),
  isNull(authTokens.usedAt),
  gt(authTokens.expiresAt, sql`now()`),
);

/** The member an invitation to this email made. */
export const invitedAs = (email: string): SQL | undefined =>
  and(
    eq(users.status, 'invited'),
    eq(users.canSignIn, true),
    sql`lower(${users.email}) = ${email}`,
  );

/** Lists active, unexpired workspace invitations addressed to an email. */
export const invitationsFor = async (email: string) => {
  const rows = await withSystem('pending personal invitations', (tx) =>
    tx
      .select({
        orgId: organizations.id,
        organization: organizations.name,
        role: users.role,
        invitedBy: users.invitedBy,
        expiresAt: authTokens.expiresAt,
      })
      .from(users)
      .innerJoin(
        organizations,
        and(eq(organizations.id, users.orgId), isNull(organizations.deletedAt)),
      )
      .innerJoin(
        authTokens,
        and(eq(authTokens.orgId, users.orgId), eq(authTokens.userId, users.id), liveInvitation),
      )
      .where(invitedAs(email))
      .orderBy(desc(authTokens.expiresAt)),
  );

  const unique = new Map<string, (typeof rows)[number]>();

  for (const row of rows) {
    if (!unique.has(row.orgId)) unique.set(row.orgId, row);
  }

  return Promise.all(
    [...unique.values()].map(async (row) => {
      const inviterId = row.invitedBy;

      const [inviter] = inviterId
        ? await withOrg(row.orgId, (tx) =>
            tx
              .select({ fullName: users.fullName, email: users.email })
              .from(users)
              .where(eq(users.id, inviterId))
              .limit(1),
          )
        : [];

      return {
        orgId: row.orgId,
        organization: row.organization,
        role: row.role,
        inviter: inviter?.fullName || inviter?.email || null,
        expiresAt: row.expiresAt,
      };
    }),
  );
};
