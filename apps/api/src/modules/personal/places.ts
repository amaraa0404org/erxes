import { accounts, type Transaction } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { ownWorkspaces } from './membership';

/** Two workspaces at once, made or restored, are counted one after the other. */
export const holdPlaces = (tx: Transaction, accountId: string) =>
  tx
    .select({ id: accounts.id })
    .from(accounts)
    .where(eq(accounts.id, accountId))
    .for('no key update');

/** Once their places are held (`holdPlaces`): LIMIT_EXCEEDED when they own all they may. */
export const assertPlaceFor = async (tx: Transaction, accountId: string) => {
  const { ownedWorkspaces, workspaceLimit } = await ownWorkspaces(tx, accountId);

  if (ownedWorkspaces >= workspaceLimit) {
    throw fail('LIMIT_EXCEEDED', `You can own up to ${workspaceLimit} workspaces`);
  }
};
