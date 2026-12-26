import { boolean, check, foreignKey, index, primaryKey, text } from 'drizzle-orm/pg-core';
import { PLUGIN_ACCESS } from '../enums';
import { inList, orgIdColumn, pgTable } from '../table';
import { updatedAt } from './common';
import { organizations } from './organizations';
import { plugins } from './plugins';

/**
 * What a plugin that `needsAccess` may do in a workspace: what its extension said last, so nobody is
 * locked out while the extension's own service is down. No row: `off`.
 */
export const pluginAccess = pgTable(
  'plugin_access',
  {
    orgId: orgIdColumn(),
    plugin: text().notNull(),
    access: text({ enum: PLUGIN_ACCESS }).notNull(),
    /** It had the plugin before the plugin needed access, and has it for good. */
    kept: boolean().default(false).notNull(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.plugin], name: 'core_plugin_access_pkey' }),
    index('core_plugin_access_plugin_idx').on(table.plugin),
    check('core_plugin_access_access_check', inList(table.access, PLUGIN_ACCESS)),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: 'core_plugin_access_org_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.plugin],
      foreignColumns: [plugins.name],
      name: 'core_plugin_access_plugin_fkey',
    }).onDelete('cascade'),
  ],
);
