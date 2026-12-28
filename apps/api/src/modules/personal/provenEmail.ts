import {
  accountIdentities,
  accountPasskeys,
  accounts,
  type Transaction,
  withAccount,
} from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import type { Person } from '~/http/accountSession';
import { endOtherSessions, type Kept } from './accounts';

/**
 * An account moved here from another server has an email nobody proved here. Its password opens the
 * workspaces it came with. Nothing comes to it by that email until its person proves the mailbox.
 */

/** The person's email where it decides what they may do; empty until they prove it. */
export const provedEmail = ({ email, emailVerified }: Person) => (emailVerified ? email : '');

const prove = (tx: Transaction, accountId: string) =>
  tx.update(accounts).set({ emailVerified: true }).where(eq(accounts.id, accountId));

/** The person signed in here showed that the mailbox is theirs too: their password stays. */
export const proveEmail = async ({ accountId, emailVerified }: Person) => {
  if (!emailVerified) await withAccount(accountId, (tx) => prove(tx, accountId));
};

/**
 * Whoever reads the mailbox came in by it alone: the ways in from before (a password, a passkey, a
 * connected method, other sessions) may be somebody else's, so they end.
 */
export const takeOver = async (tx: Transaction, accountId: string, kept: Kept) => {
  await tx.delete(accountIdentities).where(eq(accountIdentities.accountId, accountId));
  await tx.delete(accountPasskeys).where(eq(accountPasskeys.accountId, accountId));
  await endOtherSessions(tx, accountId, kept);
  await prove(tx, accountId);
};
