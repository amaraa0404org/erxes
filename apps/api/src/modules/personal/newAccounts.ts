import { accounts, withAccount, withSystem } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { extensions } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { inTurn } from '~/lib/inTurn';
import { setupRequired } from '../setup/setup.service';
import { splitFullName } from '../users/userProfile';
import { recordAccountEvent } from './activity';
import { isKnownEmail, membersWithEmail } from './membership';
import { registrationOpen } from './session';
import { giveUsername } from './usernames';

/**
 * Whether a person with a proved email may have an account: an extension's word first, then
 * anyone while registration is open, else people some workspace has or invited.
 */
const mayHaveAccount = async (email: string, method: string | null) => {
  if (await withSystem('setup status', (tx) => setupRequired(tx))) return false;

  const decided = await inTurn(extensions(), (extension) =>
    extension.accounts?.mayCreate?.({ email, method }),
  );

  return decided ?? (registrationOpen() || isKnownEmail(email));
};

export const refuseUninvited = async (email: string, method: string | null) => {
  if (await mayHaveAccount(email, method)) return;

  throw fail(
    'NOT_ENABLED',
    `No account uses ${email}, and new accounts are by invitation here. Ask a workspace's admin to invite you.`,
  );
};

/** The name columns of an account; all null until the person says who they are. */
export const namesOf = (fullName: string | null) => {
  const { firstName, lastName } = splitFullName(fullName ?? '');

  return { fullName, firstName, lastName };
};

/** The name a workspace knows this email by, for a person who hasn't said theirs. */
export const nameInWorkspaces = async (email: string) =>
  (await membersWithEmail(email)).find((member) => member.fullName)?.fullName ?? null;

/** What an account made from a code alone starts with. 409 NOT_ENABLED when it may not be made. */
export const newcomer = async (email: string) => {
  await refuseUninvited(email, null);

  const { fullName, ...parts } = namesOf(await nameInWorkspaces(email));

  return { ...parts, name: fullName ?? '' };
};

/** Logs a new account and tells the extensions. */
export const accountCreated = async (accountId: string, method: string | null) => {
  const [row] = await withAccount(accountId, async (tx) => {
    await recordAccountEvent(tx, accountId, 'account.created', { method: method ?? 'email' });

    // Better Auth keeps "no name yet" as an empty one.
    return tx
      .update(accounts)
      .set({ fullName: sql`nullif(${accounts.fullName}, '')` })
      .returning({ id: accounts.id, email: accounts.email, fullName: accounts.fullName });
  });

  if (!row) return;

  const { id, fullName } = row;

  if (fullName) await giveUsername({ id, fullName });

  await inTurn(extensions(), (extension) => extension.accounts?.created?.(row));
};
