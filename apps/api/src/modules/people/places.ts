import {
  accountMembers,
  accounts,
  type Transaction,
  type users as usersTable,
  users,
  withSystem,
} from '@erxes/core-db';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { config } from '~/config';

type Status = (typeof usersTable.$inferSelect)['status'];

interface Account {
  id: string;
  /** The address they sign in with, in lower case. */
  email: string;
}

/** The accounts that sign in with these emails; none on a server without accounts. */
export const accountsWith = async (emails: string[]): Promise<Account[]> => {
  if (!config.auth.multiOrg || !emails.length) return [];

  return withSystem('accounts with these emails', (tx) =>
    tx
      .select({ id: accounts.id, email: accounts.email })
      .from(accounts)
      .where(inArray(accounts.email, emails)),
  );
};

/**
 * Where these people stand in the scope's organisation, by account id: the member they are there,
 * the one an invitation made for them, or one with their email.
 */
export const placesOf = async (tx: Transaction, people: Account[]) => {
  const places = new Map<string, Status>();

  if (!people.length) return places;

  const ids = people.map(({ id }) => id);
  const emails = people.map(({ email }) => email);

  const rows = await tx
    .select({
      status: users.status,
      email: sql<string | null>`lower(${users.email})`,
      invitedAccountId: users.invitedAccountId,
      accountId: accountMembers.accountId,
    })
    .from(users)
    .leftJoin(
      accountMembers,
      and(eq(accountMembers.orgId, users.orgId), eq(accountMembers.userId, users.id)),
    )
    .where(
      or(
        inArray(users.invitedAccountId, ids),
        inArray(accountMembers.accountId, ids),
        inArray(sql`lower(${users.email})`, emails),
      ),
    );

  for (const { id, email } of people) {
    const mine = rows.filter(
      (row) => row.accountId === id || row.invitedAccountId === id || row.email === email,
    );

    const place = mine.find((row) => row.status !== 'disabled') ?? mine[0];

    if (place) places.set(id, place.status);
  }

  return places;
};
