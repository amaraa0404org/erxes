import { accountMembers, accounts, type Transaction, users } from '@erxes/core-db';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { inOrder } from '~/lib/sequence';
import { freeUsername } from './usernameChoice';

const Role = z.object({ role: z.string() });

/**
 * Gives every person who said their name a username made from it, the oldest account first, and
 * puts it on their member in each workspace.
 */
export const nameAccounts = async (tx: Transaction) => {
  // The database's owner may obey row level security, which hides every account here.
  const { rows } = await tx.execute(sql`select current_setting('role') as role`);
  const { role } = Role.parse(rows[0]);

  await tx.execute(sql`set local role erxes_core_system`);

  const people = await tx
    .select({ id: accounts.id, fullName: accounts.fullName })
    .from(accounts)
    .where(isNotNull(accounts.fullName))
    .orderBy(asc(accounts.createdAt), asc(accounts.id));

  await inOrder(people, async ({ id, fullName }) => {
    const username = await freeUsername(tx, fullName ?? '');

    await tx.update(accounts).set({ username }).where(eq(accounts.id, id));
  });

  await tx
    .update(users)
    .set({ username: accounts.username })
    .from(accountMembers)
    .innerJoin(accounts, eq(accounts.id, accountMembers.accountId))
    .where(
      and(
        eq(users.orgId, accountMembers.orgId),
        eq(users.id, accountMembers.userId),
        isNotNull(accounts.username),
      ),
    );

  // Later migrations share this transaction.
  await tx.execute(sql`select set_config('role', ${role}, true)`);
};
