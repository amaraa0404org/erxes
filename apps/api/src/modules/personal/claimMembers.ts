import {
  accountMembers,
  accounts,
  organizations,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, asc, eq, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { inTurn } from '~/lib/inTurn';
import { signJwt } from '~/lib/signing';
import { notDeleted, stillThere } from '~/modules/organizations/live';
import { isPerson, signsIn } from './membership';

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
const lockedOf = async (
  accountId: string,
  member: Member & { name: string; deletedAt: Date | null },
) => ({
  orgId: member.orgId,
  name: member.name,
  deleted: member.deletedAt !== null,
  ticket: await signJwt(
    { org: member.orgId, user: member.id, sv: member.sessionVersion },
    { ...UNLOCK, subject: accountId, expiresInSeconds: 3600 },
  ),
});

const isProved = async (tx: Transaction, accountId: string) => {
  const [account] = await tx
    .select({ emailVerified: accounts.emailVerified })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .limit(1);

  return account?.emailVerified ?? false;
};

/**
 * Adds the workspaces where `email` is an active member to the account, once the person proved
 * they read that mailbox: until then, none. A member that already belongs to someone's account
 * stays theirs, unless `take`: the person asked for this email's workspaces by proving it now. A
 * member with two-factor sign-in isn't added: it comes back in `locked`. Until its last day a
 * deleted one is theirs from now on too, to restore; it isn't among the `added`.
 */
export const claimMembers = async (accountId: string, email: string, take = false) => {
  const { added, locked } = await withSystem('claim memberships', async (tx) => {
    await dropEnded(tx, accountId);

    if (!take && !(await isProved(tx, accountId))) return { added: [], locked: [] };

    const rows = await tx
      .select({
        orgId: users.orgId,
        name: organizations.name,
        id: users.id,
        sessionVersion: users.sessionVersion,
        totpEnabledAt: users.totpEnabledAt,
        deletedAt: organizations.deletedAt,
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
          isPerson,
          stillThere,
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

    return {
      added: open.filter((row) => !row.deletedAt),
      locked: rows.filter((row) => row.totpEnabledAt),
    };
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
