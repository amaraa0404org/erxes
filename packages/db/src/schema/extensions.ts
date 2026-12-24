import { jsonb, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { pgTable } from '../table';

/**
 * The few values a server's extensions keep here (`ExtensionStore`), each under its extension's
 * name. Deployment-wide (no organisation): no row level security.
 */
export const extensionValues = pgTable(
  'extension_values',
  {
    extension: text().notNull(),
    key: text().notNull(),
    value: jsonb().$type<unknown>().notNull(),
    updatedAt: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ name: 'core_extension_values_pkey', columns: [table.extension, table.key] }),
  ],
);
