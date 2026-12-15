import { ACCOUNT_LINK_PROOFS } from '../enums';
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { inList, orgIdColumn, pgTable } from '../table';
import { createdAt } from './common';
import { organizations } from './organizations';

/**
 * Members of different organisations one person proved they control (CORE_MULTI_ORG): rows with
 * the same `accountId` are one person's memberships, so one browser session works in each. A
 * member is in at most one account, an account has at most one member per organisation.
 * `sessionVersion` is the member's when linked: a sign-out everywhere, password change or
 * two-factor change there ends the link until it is proved again.
 */
export const accountLinks = pgTable(
  'account_links',
  {
    orgId: orgIdColumn(),
    userId: text().notNull(),
    accountId: text().notNull(),
    sessionVersion: integer().notNull(),
    proof: text({ enum: ACCOUNT_LINK_PROOFS }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId], name: 'core_account_links_pkey' }),
    uniqueIndex('core_account_links_org_account_key').on(table.orgId, table.accountId),
    // An account's memberships, read across organisations before one is chosen.
    index('core_account_links_account_idx').on(table.accountId),
    check('core_account_links_proof_check', inList(table.proof, ACCOUNT_LINK_PROOFS)),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: 'core_account_links_org_id_fkey',
    }).onDelete('cascade'),
  ],
);
