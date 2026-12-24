import { accountIdentities, accountLogins, withAccount } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { signInMethods } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { recordAccountEvent } from './activity';
import { canEmailCodes } from './codes';
import type { Person } from './session';

/** Every method this server offers, with the email connected to this account there. */
export const connectedMethods = async (accountId: string) => {
  const rows = await withAccount(accountId, (tx) => tx.select().from(accountIdentities));

  return signInMethods()
    .filter((method) => method.kind === 'redirect')
    .map(({ id, label, button }) => ({
      id,
      label,
      button,
      email: rows.find((row) => row.method === id)?.email ?? null,
    }))
    .filter(({ button, email }) => button !== false || email);
};

export const disconnectMethod = (person: Person, method: string) =>
  withAccount(person.accountId, async (tx) => {
    const [login] = await tx.select().from(accountLogins).limit(1);
    const rows = await tx.select().from(accountIdentities);

    if (!rows.some((row) => row.method === method)) {
      throw fail('NOT_FOUND', 'That sign-in method is not connected');
    }

    if (!login?.passwordHash && !canEmailCodes() && rows.length === 1) {
      throw fail('LAST_LOGIN', 'Set a password first: nothing else would sign you in');
    }

    await tx.delete(accountIdentities).where(eq(accountIdentities.method, method));
    await recordAccountEvent(tx, person.accountId, 'account.method_removed', { method });
  });
