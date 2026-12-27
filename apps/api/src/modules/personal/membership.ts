import {
  accountMembers,
  accounts,
  organizations,
  readAsSystem,
  readInOrg,
  roles,
  type Transaction,
  users,
  entitlements,
} from '@erxes/core-db';
import { and, asc, count, eq, gt, isNotNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Request } from 'express';
import { config } from '~/config';
import { extensions, signInMethod } from '~/extensions/extensions';
import { callerOfRow } from '~/http/members';
import { workspaceUnavailable } from '~/http/requestedOrg';
import { inTurn } from '~/lib/inTurn';
import { notDeleted } from '~/modules/organizations/live';
import { currentServerRules } from '~/modules/organizations/serverRules';
import { heardStanding, standingNow } from '~/modules/plans/standing';
import type { Person } from './session';

/** A member who signs in as a person: active, theirs to use, not a visiting erxes employee. */
export const isPerson = and(
  eq(users.status, 'active'),
  eq(users.canSignIn, true),
  eq(users.kind, 'member'),
  eq(users.isSupport, false),
);

/** Such a member, of a workspace that is there to work in. */
export const signsIn = and(isPerson, notDeleted);

/** Of a workspace that is there, or deleted and not over its last day yet. */
export const stillThere = or(notDeleted, gt(organizations.purgeAt, sql`now()`));

/** The member a membership stands for, until a reset or the member being disabled ends it. */
export const isTheirMember = and(
  eq(users.orgId, accountMembers.orgId),
  eq(users.id, accountMembers.userId),
  eq(users.sessionVersion, accountMembers.sessionVersion),
);

const deleters = alias(users, 'deleters');

interface Which {
  /** Only this workspace. */
  orgId?: string;
  /** Deleted ones that can be restored, too. */
  deleted?: boolean;
}

/**
 * The person's memberships that hold now, by workspace name. A sign-in server knows none: erxes
 * brings a member up to date when its person arrives there.
 */
const readMemberships = async (accountId: string, { orgId, deleted }: Which) => {
  if (config.signInServer.home) return [];

  const read = (tx: Transaction) =>
    tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        logoUrl: organizations.logoUrl,
        role: roles.name,
        roleKey: roles.key,
        userId: users.id,
        version: users.sessionVersion,
        permissions: roles.permissions,
        isSupport: users.isSupport,
        standing: standingNow(eq(entitlements.orgId, users.orgId)),
        timezone: organizations.timezone,
        deletedAt: organizations.deletedAt,
        purgeAt: organizations.purgeAt,
        byOwner: isNotNull(organizations.deletedBy).mapWith(Boolean),
        deletedBy: sql<
          string | null
        >`coalesce(nullif(${deleters.fullName}, ''), ${deleters.email})`,
        deleterEmail: deleters.email,
        /** Why it was deleted, or closed before; read for a deleted one only. */
        reason: sql<string | null>`case when ${organizations.deletedAt} is not null then coalesce(
          ${organizations.deletedReason},
          (
            select ${entitlements.closedReason} from ${entitlements}
            where ${entitlements.orgId} = ${organizations.id}
          )
        ) end`,
      })
      .from(accountMembers)
      .innerJoin(users, isTheirMember)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .leftJoin(
        deleters,
        and(eq(deleters.orgId, organizations.id), eq(deleters.id, organizations.deletedBy)),
      )
      .where(
        and(eq(accountMembers.accountId, accountId), deleted ? and(isPerson, stillThere) : signsIn),
      )
      .orderBy(asc(organizations.name), asc(organizations.id));

  return orgId ? readInOrg(orgId, read) : readAsSystem('a person’s workspaces', read);
};

type Membership = Awaited<ReturnType<typeof readMemberships>>[number];

/** The memberships of workspaces they work in now; only `orgId`'s when given. */
export const membershipsOf = (accountId: string, orgId?: string) =>
  readMemberships(accountId, { orgId });

/** Their membership of one workspace, though it is deleted. */
export const membershipIn = async (accountId: string, orgId: string) =>
  (await readMemberships(accountId, { orgId, deleted: true }))[0];

/** The workspaces the person owns at this moment. */
export const workspacesOwnedBy = async (accountId: string) =>
  (await membershipsOf(accountId))
    .filter((row) => row.roleKey === 'owner')
    .map(({ orgId, name }) => ({ orgId, name }));

/** Every workspace they own: closed ones too, and deleted ones until they are removed. */
export const allWorkspacesOwnedBy = async (accountId: string) =>
  (await readMemberships(accountId, { deleted: true }))
    .filter((row) => row.roleKey === 'owner')
    .map(({ orgId, name, standing, deletedAt, deleterEmail }) => ({
      orgId,
      name,
      status: standing,
      deletedAt: deletedAt?.toISOString() ?? null,
      deletedBy: deletedAt ? deleterEmail : null,
    }));

/** How many workspaces the person owns, of how many they may; ones they were invited to are free. */
export const ownWorkspaces = async (tx: Transaction, accountId: string) => {
  const [account] = await tx
    .select({ limit: accounts.workspaceLimit })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1);

  const [owned] = await tx
    .select({ count: count() })
    .from(accountMembers)
    .innerJoin(users, isTheirMember)
    .innerJoin(organizations, eq(organizations.id, users.orgId))
    .where(and(eq(accountMembers.accountId, accountId), eq(users.role, 'owner'), signsIn));

  return {
    ownedWorkspaces: owned?.count ?? 0,
    workspaceLimit: account?.limit ?? (await currentServerRules()).workspacesPerPerson,
  };
};

/** The sign-in method an extension wants for this workspace, when it isn't the one they used. */
export const missingSignIn = async (person: Person, orgId: string) => {
  const { email, method } = person;

  const required = await inTurn(extensions(), ({ workspaces }) =>
    workspaces?.requiredSignIn?.({ orgId, email, method }),
  );

  return required && required !== method ? (signInMethod(required) ?? null) : null;
};

/** Each workspace with the sign-in it still asks for, if any. */
const withSignIn = (person: Person, rows: Membership[]) =>
  Promise.all(
    rows.map(async (row) => {
      const method = await missingSignIn(person, row.orgId);

      return {
        ...row,
        owner: row.roleKey === 'owner',
        signIn: method && { label: method.label, url: `/core/v1/sign-in/${method.id}` },
      };
    }),
  );

/** The person's workspaces, each with the sign-in it still asks for, if any. */
export const workspacesOf = async (person: Person) =>
  withSignIn(person, await membershipsOf(person.accountId));

type Shown = Awaited<ReturnType<typeof withSignIn>>[number];

/** One that is deleted, until its last day: its owners learn more of it than its other members. */
const deletedRow = ({ orgId, name, logoUrl, ...row }: Shown) => ({
  orgId,
  name,
  logoUrl,
  owned:
    row.owner && row.deletedAt && row.purgeAt
      ? {
          timezone: row.timezone,
          deletedAt: row.deletedAt,
          purgeAt: row.purgeAt,
          deletedBy: row.deletedBy,
          restorable: row.byOwner,
          reason: row.byOwner ? null : row.reason,
          signIn: row.signIn,
        }
      : null,
});

/** Every workspace of theirs, those that are deleted apart: read at once. */
export const workspacesAndDeleted = async (person: Person) => {
  const rows = await withSignIn(person, await readMemberships(person.accountId, { deleted: true }));

  return {
    organizations: rows.filter((row) => !row.deletedAt),
    deleted: rows.filter((row) => row.deletedAt).map(deletedRow),
  };
};

/** The workspaces this session opens now. */
export const accessible = async (person: Person) =>
  (await workspacesOf(person)).filter((row) => !row.signIn);

/**
 * The person's member in `target`, or in their first workspace when the request names none. Their
 * membership holds only for an active member who may sign in, so it is all a request asks.
 */
export const enterWorkspace = async (req: Request, person: Person, target?: string) => {
  const [row] = target
    ? await membershipsOf(person.accountId, target)
    : (await accessible(person)).slice(0, 1);

  if (!row || (target && (await missingSignIn(person, target)))) throw workspaceUnavailable();

  const { orgId, userId, roleKey, permissions, isSupport, version, standing } = row;

  heardStanding(orgId, standing);
  req.sessionVersion = version;
  req.log.setBindings({ orgId, actorId: userId, accountId: person.accountId });

  return { caller: callerOfRow({ id: userId, role: roleKey, permissions, isSupport }), orgId };
};
