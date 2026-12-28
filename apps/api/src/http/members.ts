import { type Caller, readInOrg, roles, users, entitlements } from '@erxes/core-db';
import { and, eq, not } from 'drizzle-orm';
import { heardStanding, standingNow } from '~/modules/plans/standing';
import { actsNow } from '~/modules/supportAccess/onVisit';
import { hasEnded } from './endedSessions';

/**
 * A member with their role's permissions, read on every request (erxes support while visiting);
 * none for a session they signed out of.
 */
export const memberRow = async (orgId: string, userId: string, sessionId?: string) => {
  const [user] = await readInOrg(orgId, (tx) =>
    tx
      .select({
        id: users.id,
        kind: users.kind,
        role: users.role,
        status: users.status,
        canSignIn: users.canSignIn,
        sessionVersion: users.sessionVersion,
        permissions: roles.permissions,
        isSupport: users.isSupport,
        standing: standingNow(eq(entitlements.orgId, users.orgId)),
      })
      .from(users)
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .where(
        and(
          eq(users.id, userId),
          actsNow(tx),
          sessionId === undefined ? undefined : not(hasEnded(tx, sessionId)),
        ),
      )
      .limit(1),
  );

  if (user) heardStanding(orgId, user.standing);

  return user;
};

type MemberRow = NonNullable<Awaited<ReturnType<typeof memberRow>>>;

export const callerOfRow = (user: Pick<MemberRow, 'id' | 'role' | 'permissions' | 'isSupport'>) =>
  ({
    type: 'user',
    userId: user.id,
    role: user.role,
    permissions: user.permissions,
    ...(user.isSupport ? { support: true } : {}),
  }) satisfies Caller;

/**
 * The member a token names, if still active at the token's session version,
 * with their role's permissions. Role and status are read on every request,
 * so a disabled member or a role change applies at once. erxes support counts
 * only while their visit lasts: its end cuts off every session, key and app.
 * `sessionId`: and only until they sign that session out.
 */
export const memberOf = async (
  orgId: string,
  userId: string,
  sessionVersion?: number,
  sessionId?: string,
) => {
  const user = await memberRow(orgId, userId, sessionId);

  // Disabled, kept on the team without sign-in, erxes support after the visit, or the session
  // predates a password change, reset or sign-out everywhere.
  if (user?.status !== 'active' || !user.canSignIn) return null;

  if (sessionVersion !== undefined && user.sessionVersion !== sessionVersion) return null;

  return callerOfRow(user);
};
