import {
  accountLinks,
  type Db,
  organizations,
  roles,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { config } from '~/config';

/** Who the browser session signed in as: its own organisation and member. */
export interface HomeSession {
  orgId: string;
  userId: string;
}

/**
 * One change to links or profile shares at a time, across replicas: an account's rows are read,
 * then written, and a share must not land after the link it relies on is gone.
 */
export const lockLinks = (tx: Db) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext('core_account_links'))`);

/** A reset invalidates the proof even if this member signs in again as the home member. */
export const accountIdOf = async (home: HomeSession) => {
  const [row] = await withOrg(home.orgId, (tx) =>
    tx
      .select({ accountId: accountLinks.accountId })
      .from(accountLinks)
      .innerJoin(
        users,
        and(
          eq(users.id, accountLinks.userId),
          eq(users.sessionVersion, accountLinks.sessionVersion),
        ),
      )
      .where(eq(accountLinks.userId, home.userId))
      .limit(1),
  );

  return row?.accountId;
};

/**
 * The member the home session's person has in `orgId`, while multi-organisation sessions are on,
 * the organisation isn't deleted and the link holds: the member's session version is still the
 * one they linked at. Their status and role are the caller's check (`memberOf`).
 */
export const linkTo = (home: HomeSession, orgId: string) => {
  if (!config.auth.multiOrg || orgId === home.orgId) return undefined;

  return withSystem('linked organisation', async () => {
    const accountId = await accountIdOf(home);

    if (!accountId) return undefined;

    const [link] = await withOrg(orgId, (tx) =>
      tx
        .select({ userId: accountLinks.userId, sessionVersion: accountLinks.sessionVersion })
        .from(accountLinks)
        .innerJoin(organizations, eq(organizations.id, accountLinks.orgId))
        .where(and(eq(accountLinks.accountId, accountId), isNull(organizations.deletedAt)))
        .limit(1),
    );

    return link;
  });
};

/** A member as the organisation list shows them: their organisation and role's names. */
const workspaceColumns = {
  orgId: organizations.id,
  name: organizations.name,
  role: roles.name,
  userId: users.id,
};

const other = alias(accountLinks, 'other');

/**
 * The session's organisations: its own, then each linked one where the member is active, signs
 * in and the link holds (multi-organisation sessions on), by name.
 */
export const workspacesOf = (home: HomeSession) =>
  withSystem('organisation list', async (tx) => {
    const own = await withOrg(home.orgId, (orgTx) =>
      orgTx
        .select(workspaceColumns)
        .from(users)
        .innerJoin(organizations, eq(organizations.id, users.orgId))
        .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
        .where(eq(users.id, home.userId))
        .limit(1),
    );

    const accountId = config.auth.multiOrg ? await accountIdOf(home) : undefined;

    if (!accountId) return own;

    // The account's members in other organisations: the one lookup across organisations.
    const linked = await tx
      .select(workspaceColumns)
      .from(other)
      .innerJoin(
        users,
        and(
          eq(users.orgId, other.orgId),
          eq(users.id, other.userId),
          eq(users.sessionVersion, other.sessionVersion),
        ),
      )
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .where(
        and(
          eq(other.accountId, accountId),
          ne(users.id, home.userId),
          eq(users.status, 'active'),
          eq(users.canSignIn, true),
          eq(users.isSupport, false),
          isNull(organizations.deletedAt),
        ),
      )
      .orderBy(asc(organizations.name), asc(organizations.id));

    return [...own, ...linked];
  });
