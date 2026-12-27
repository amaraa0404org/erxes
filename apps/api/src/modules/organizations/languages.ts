import { accountMembers, accounts, organizations, type Transaction } from '@erxes/core-db';
import { and, eq, isNotNull } from 'drizzle-orm';

/**
 * The languages a workspace's people picked, by member id. They are kept with their accounts, which
 * `withOrg` can't read: it takes the system's transaction.
 */
export const languagesIn = async (system: Transaction, orgId: string) => {
  const rows = await system
    .select({ userId: accountMembers.userId, language: accounts.language })
    .from(accountMembers)
    .innerJoin(
      organizations,
      and(eq(organizations.id, accountMembers.orgId), eq(organizations.id, orgId)),
    )
    .innerJoin(accounts, eq(accounts.id, accountMembers.accountId))
    .where(isNotNull(accounts.language));

  return new Map(rows.map(({ userId, language }) => [userId, language]));
};

/** The one of our emails' languages to write in: the person's own, else their workspace's country's. */
export const spokenBy = (language: string | null | undefined, country: string | null) =>
  (language ?? (country === 'MN' ? 'mn' : 'en')) === 'mn' ? 'mn' : 'en';
