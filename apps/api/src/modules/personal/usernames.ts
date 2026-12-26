import { accounts, savepoint, type Transaction, withSystem } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { fail, pgCode } from '~/http/errors';
import { membershipsOf } from './membership';
import { applyPatchToMember } from './syncProfile';
import { freeUsername, isReserved } from './usernameChoice';

/** 409 TAKEN for a name kept back; one somebody has fails on its unique index. */
export const assertNotReserved = (username: string | undefined) => {
  if (username && isReserved(username)) {
    throw fail('TAKEN', 'This username is taken', { field: 'username' });
  }
};

export const suggestUsername = (fullName: string) =>
  withSystem('suggest a username', (tx) => freeUsername(tx, fullName));

/** Whether the account may take the name: free, or its own already. */
export const mayTake = async (accountId: string, username: string) => {
  if (isReserved(username)) return false;

  const [holder] = await withSystem('check a username', (tx) =>
    tx.select({ id: accounts.id }).from(accounts).where(eq(accounts.username, username)).limit(1),
  );

  return !holder || holder.id === accountId;
};

const TRIES = 3;

/**
 * Saves a free username on an account and answers it, or the one it has meanwhile; again when
 * someone just took the same one.
 */
const nameAccount = async (
  tx: Transaction,
  account: { id: string; fullName: string },
  tries = TRIES,
): Promise<string> => {
  const username = await freeUsername(tx, account.fullName);

  try {
    const [named] = await savepoint((sp) =>
      sp
        .update(accounts)
        .set({ username: sql`coalesce(${accounts.username}, ${username})` })
        .where(eq(accounts.id, account.id))
        .returning({ username: accounts.username }),
    );

    return named?.username ?? username;
  } catch (error) {
    if (pgCode(error) !== '23505' || tries <= 1) throw error;

    return nameAccount(tx, account, tries - 1);
  }
};

/** Gives a person who has a name but no username one, here and in every workspace. */
export const giveUsername = async (account: { id: string; fullName: string }) => {
  const username = await withSystem('give a username', (tx) => nameAccount(tx, account));
  const spaces = await membershipsOf(account.id);

  await Promise.all(
    spaces.map((space) => applyPatchToMember(space.orgId, space.userId, { username })),
  );

  return username;
};
