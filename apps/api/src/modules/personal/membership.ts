import {
  accountMembers,
  accounts,
  organizations,
  readAsSystem,
  readInOrg,
  roles,
  type Transaction,
  users,
  withOrg,
  withSystem,
  entitlements,
} from '@erxes/core-db';
import { and, asc, count, eq, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { extensions, signInMethod } from '~/extensions/extensions';
import { callerOfRow } from '~/http/members';
import { workspaceUnavailable } from '~/http/requestedOrg';
import { inTurn } from '~/lib/inTurn';
import { signJwt } from '~/lib/signing';
import { notDeleted } from '~/modules/organizations/live';
import { heardStanding, standingNow } from '~/modules/plans/standing';
import type { Person } from './session';

/** A member who signs in as a person: active, theirs to use, not a visiting erxes employee. */
export const signsIn = and(
  eq(users.status, 'active'),
  eq(users.canSignIn, true),
  eq(users.kind, 'member'),
  eq(users.isSupport, false),
  notDeleted,
);

/** The member a membership stands for, until a reset or the member being disabled ends it. */
export const isTheirMember = and(
  eq(users.orgId, accountMembers.orgId),
  eq(users.id, accountMembers.userId),
  eq(users.sessionVersion, accountMembers.sessionVersion),
);

/**
 * The person's memberships that hold now, by workspace name; only `orgId`'s when given. A sign-in
 * server knows none: erxes brings a member up to date when its person arrives there.
 */
export const membershipsOf = async (accountId: string, orgId?: string) => {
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
      })
      .from(accountMembers)
      .innerJoin(users, isTheirMember)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .where(and(eq(accountMembers.accountId, accountId), signsIn))
      .orderBy(asc(organizations.name), asc(organizations.id));

  return orgId ? readInOrg(orgId, read) : readAsSystem('a person’s workspaces', read);
};

/** The workspaces the person owns at this moment. */
export const workspacesOwnedBy = async (accountId: string) =>
  (await membershipsOf(accountId))
    .filter((row) => row.roleKey === 'owner')
    .map(({ orgId, name }) => ({ orgId, name }));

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
    workspaceLimit: account?.limit ?? config.auth.workspacesPerPerson,
  };
};

/** The sign-in method an extension wants for this workspace, when it isn't the one they used. */
export const missingSignIn = async (person: Pick<Person, 'email' | 'method'>, orgId: string) => {
  const { email, method } = person;

  const required = await inTurn(extensions(), ({ workspaces }) =>
    workspaces?.requiredSignIn?.({ orgId, email, method }),
  );

  return required && required !== method ? (signInMethod(required) ?? null) : null;
};

/** The person's workspaces, each with the sign-in it still asks for, if any. */
export const workspacesOf = async (person: Person) => {
  const rows = await membershipsOf(person.accountId);

  return Promise.all(
    rows.map(async (row) => {
      const method = await missingSignIn(person, row.orgId);

      return {
        ...row,
        signIn: method && { label: method.label, url: `/core/v1/sign-in/${method.id}` },
      };
    }),
  );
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

interface Member {
  orgId: string;
  id: string;
  sessionVersion: number;
}

/** Memberships a reset or a disabled member ended: gone, so a proof can make them again. */
const dropEnded = (tx: Transaction, accountId: string) =>
  tx
    .delete(accountMembers)
    .where(
      and(
        eq(accountMembers.accountId, accountId),
        sql`not exists (select 1 from ${users} where ${users.orgId} = ${accountMembers.orgId} and ${users.id} = ${accountMembers.userId} and ${users.sessionVersion} = ${accountMembers.sessionVersion})`,
      ),
    );

/**
 * A member gets the person's username, and one added by an email alone also the name and picture
 * they go by.
 */
const nameMember = async (tx: Transaction, accountId: string, member: Member) => {
  const [person] = await tx
    .select({
      username: accounts.username,
      fullName: accounts.fullName,
      firstName: accounts.firstName,
      lastName: accounts.lastName,
      avatarUrl: accounts.avatarUrl,
    })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1);

  if (!person?.fullName) return;

  const { username, ...names } = person;

  await withOrg(member.orgId, async (scoped) => {
    if (username) await scoped.update(users).set({ username }).where(eq(users.id, member.id));

    await scoped
      .update(users)
      .set({ ...names, avatarUrl: sql`coalesce(${users.avatarUrl}, ${names.avatarUrl})` })
      .where(and(eq(users.id, member.id), isNull(users.fullName)));
  });
};

/** Makes the member the person's, whoever's it was: only after they proved it is theirs. */
export const attach = async (tx: Transaction, accountId: string, member: Member) => {
  await dropEnded(tx, accountId);
  await tx
    .insert(accountMembers)
    .values({
      orgId: member.orgId,
      userId: member.id,
      accountId,
      sessionVersion: member.sessionVersion,
    })
    .onConflictDoUpdate({
      target: [accountMembers.orgId, accountMembers.userId],
      set: { accountId, sessionVersion: member.sessionVersion },
    });
  await nameMember(tx, accountId, member);
};

export const UNLOCK = { typ: 'erxes-account-unlock+jwt', audience: 'erxes-account' };

/** A member only their authenticator opens: `personal.unlock` with this ticket and a code. */
const lockedOf = async (accountId: string, member: Member & { name: string }) => ({
  orgId: member.orgId,
  name: member.name,
  ticket: await signJwt(
    { org: member.orgId, user: member.id, sv: member.sessionVersion },
    { ...UNLOCK, subject: accountId, expiresInSeconds: 3600 },
  ),
});

/**
 * Adds the workspaces where `email` is an active member to the account, once the person proved
 * they read that mailbox. A member that already belongs to someone's account stays theirs, unless
 * `take`: the person asked for this email's workspaces by proving it now. A member with two-factor
 * sign-in isn't added: it comes back in `locked`.
 */
export const claimMembers = async (accountId: string, email: string, take = false) => {
  const { added, locked } = await withSystem('claim memberships', async (tx) => {
    await dropEnded(tx, accountId);

    const rows = await tx
      .select({
        orgId: users.orgId,
        name: organizations.name,
        id: users.id,
        sessionVersion: users.sessionVersion,
        totpEnabledAt: users.totpEnabledAt,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .leftJoin(
        accountMembers,
        and(eq(accountMembers.orgId, users.orgId), eq(accountMembers.userId, users.id)),
      )
      .where(
        and(
          sql`lower(${users.email}) = ${email}`,
          signsIn,
          or(
            isNull(accountMembers.accountId),
            ne(accountMembers.sessionVersion, users.sessionVersion),
            take ? ne(accountMembers.accountId, accountId) : undefined,
          ),
          // Another member of theirs in that workspace already: one person, one member.
          sql`not exists (select 1 from core_account_members mine where mine.org_id = ${users.orgId} and mine.account_id = ${accountId})`,
        ),
      )
      .orderBy(asc(organizations.name));

    const open = rows.filter((row) => !row.totpEnabledAt);

    // One transaction, one connection: in turn.
    await inTurn(open, (member) => attach(tx, accountId, member));

    return { added: open, locked: rows.filter((row) => row.totpEnabledAt) };
  });

  return {
    added,
    locked: await Promise.all(locked.map((member) => lockedOf(accountId, member))),
  };
};

const PersonInWorkspaces = z.object({ known: z.boolean(), full_name: z.string().nullable() });

/** The same two answers for a sign-in server, whose role reads no members (`signInRole.ts`). */
const askWorkspaces = async (email: string) => {
  const { rows } = await withSystem('a person’s email in workspaces', (tx) =>
    tx.execute(sql`select known, full_name from core_sign_in_person(${email})`),
  );

  return PersonInWorkspaces.parse(rows[0]);
};

/** The name the first workspace with this email knows them by: what a new account starts from. */
export const nameInWorkspaces = async (email: string) => {
  if (config.signInServer.home) return (await askWorkspaces(email)).full_name;

  const [row] = await withSystem('a person’s name in workspaces', (tx) =>
    tx
      .select({ fullName: users.fullName })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(and(sql`lower(${users.email}) = ${email}`, signsIn, isNotNull(users.fullName)))
      .orderBy(asc(users.createdAt))
      .limit(1),
  );

  return row?.fullName ?? null;
};

/** Whether this email is an active or invited member anywhere: such a person may have an account. */
export const isKnownEmail = async (email: string) => {
  if (config.signInServer.home) return (await askWorkspaces(email)).known;

  const [row] = await withSystem('known email', (tx) =>
    tx
      .select({ id: users.id })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(
        and(
          sql`lower(${users.email}) = ${email}`,
          or(signsIn, and(eq(users.status, 'invited'), notDeleted)),
        ),
      )
      .limit(1),
  );

  return Boolean(row);
};
