import {
  accountMembers,
  accounts,
  authTokens,
  type Transaction,
  users,
  withSystem,
} from '@erxes/core-db';
import { and, eq, exists, inArray, or, sql } from 'drizzle-orm';
import { config } from '~/config';
import { liveInvitation } from '../personal/invitationList';
import type { UserRow } from '../users/userRows';

/** Someone to invite: their address in lower case, and their account when they have one. */
export interface Invitee {
  email: string;
  accountId?: string;
}

/** A member someone is, or was, in the scope's organisation. */
export interface Place {
  member: UserRow;
  /** Invited, with a link that still works. */
  waiting: boolean;
}

/** The accounts that sign in with these emails; none on a server without accounts. */
export const accountsWith = async (emails: string[]) => {
  if (!config.auth.multiOrg || !emails.length) return [];

  return withSystem('accounts with these emails', (tx) =>
    tx
      .select({ id: accounts.id, email: accounts.email })
      .from(accounts)
      .where(inArray(accounts.email, emails)),
  );
};

/**
 * Where each of these people stands in the scope's organisation, in their order: the members with
 * their email (first), the one an invitation made for their account, or the one they are.
 */
export const placesOf = async (tx: Transaction, people: Invitee[]): Promise<Place[][]> => {
  if (!people.length) return [];

  const ids = people.flatMap(({ accountId }) => accountId ?? []);
  const emails = people.map(({ email }) => email);

  const rows = await tx
    .select({
      member: users,
      accountId: accountMembers.accountId,
      invited: sql<boolean>`${exists(
        tx
          .select({ id: authTokens.id })
          .from(authTokens)
          .where(
            and(eq(authTokens.orgId, users.orgId), eq(authTokens.userId, users.id), liveInvitation),
          ),
      )}`,
    })
    .from(users)
    .leftJoin(
      accountMembers,
      and(eq(accountMembers.orgId, users.orgId), eq(accountMembers.userId, users.id)),
    )
    .where(
      or(
        inArray(sql`lower(${users.email})`, emails),
        inArray(users.invitedAccountId, ids),
        inArray(accountMembers.accountId, ids),
      ),
    );

  return people.map(({ email, accountId }) => {
    const byEmail = rows.filter(({ member }) => member.email?.toLowerCase() === email);

    const byAccount = rows.filter(
      (row) =>
        accountId !== undefined &&
        !byEmail.includes(row) &&
        [row.accountId, row.member.invitedAccountId].includes(accountId),
    );

    return [...byEmail, ...byAccount].map(({ member, invited }) => ({
      member,
      waiting: member.status === 'invited' && invited,
    }));
  });
};

/** On the team, or asked and still to answer: not somebody to invite now. */
export const isTaken = ({ member, waiting }: Place) =>
  waiting || member.status === 'active' || member.kind !== 'member' || member.isSupport;
