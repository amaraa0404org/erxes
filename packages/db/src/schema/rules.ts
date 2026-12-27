import { sql } from 'drizzle-orm';
import { check, foreignKey, integer, text, timestamp } from 'drizzle-orm/pg-core';
import { orgIdColumn, pgTable } from '../table';
import { updatedAt } from './common';
import { organizations } from './organizations';

/**
 * The limits every workspace of this server lives by, changed without a deploy: one row,
 * `default`. A null column follows the server's settings. Deployment-wide (no organisation): no row
 * level security.
 */
export const serverRules = pgTable(
  'server_rules',
  {
    id: text().primaryKey(),
    /** What a workspace's files may take in the server's storage. */
    storageLimitMb: integer(),
    /** Workspaces a person may own. */
    workspacesPerPerson: integer(),
    /** Days a plugin that left the plan stays read-only before it turns off. */
    unpaidGraceDays: integer(),
    /** Days a deleted workspace can be restored before it is removed. */
    deleteRestoreDays: integer(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check('core_server_rules_id_check', sql`${table.id} = 'default'`),
    check('core_server_rules_storage_limit_mb_check', sql`${table.storageLimitMb} >= 100`),
    check(
      'core_server_rules_workspaces_per_person_check',
      sql`${table.workspacesPerPerson} between 1 and 100`,
    ),
    check(
      'core_server_rules_unpaid_grace_days_check',
      sql`${table.unpaidGraceDays} between 0 and 90`,
    ),
    check(
      'core_server_rules_delete_restore_days_check',
      sql`${table.deleteRestoreDays} between 1 and 365`,
    ),
  ],
);

/** More storage for one workspace than the rules give, until a day, for a reason. */
export const workspaceOverrides = pgTable(
  'workspace_overrides',
  {
    orgId: orgIdColumn().primaryKey(),
    storageLimitMb: integer().notNull(),
    reason: text().notNull(),
    expiresAt: timestamp({ withTimezone: true, mode: 'date' }).notNull(),
    /** Who allowed it, as the server's console named them. */
    grantedBy: text().notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check('core_workspace_overrides_storage_limit_mb_check', sql`${table.storageLimitMb} >= 100`),
    check('core_workspace_overrides_reason_check', sql`char_length(trim(${table.reason})) >= 3`),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: 'core_workspace_overrides_org_id_fkey',
    }).onDelete('cascade'),
  ],
);
