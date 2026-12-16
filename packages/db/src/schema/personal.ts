import { PERSONAL_NOTE_KINDS } from '../enums';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { accountIdColumn, inList, pgTable } from '../table';
import { accounts } from './accounts';
import { createdAt, updatedAt } from './common';

/** A personal login is independent of every employer's directory and team record. */
export const accountLogins = pgTable(
  'account_logins',
  {
    accountId: accountIdColumn().primaryKey(),
    email: text().notNull(),
    passwordHash: text().notNull(),
    /** One-way, versioned grants. A password reset in a workspace never opens this account. */
    grants: jsonb()
      .$type<{ orgId: string; userId: string; version: number }[]>()
      .default([])
      .notNull(),
    /** Sealed authenticator secret and one-use recovery code digests. */
    factor: jsonb().$type<{ sealed: string; lastStep: number | null; codes: string[] }>(),
    failedChecks: integer().notNull().default(0),
    blockedUntil: timestamp({ withTimezone: true }),
    resetHash: text(),
    resetExpires: timestamp({ withTimezone: true }),
    sessionVersion: integer().notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('core_account_logins_email_key').on(table.email),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_logins_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/** Each grant is encrypted for its account. Tenant jobs have no account scope. */
export const personalConnections = pgTable(
  'personal_connections',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    key: text().notNull(),
    name: text().notNull(),
    sealed: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('core_personal_connections_account_key_name').on(
      table.accountId,
      table.key,
      table.name,
    ),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_personal_connections_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/** The set of workspaces needed to view a conversation includes every source of its replies. */
export const personalThreads = pgTable(
  'personal_threads',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    title: text().notNull(),
    sources: jsonb()
      .$type<{ orgId: string; userId: string; version: number; permissions: string[] }[]>()
      .notNull()
      .default([]),
    messages: jsonb().$type<{ role: 'user' | 'assistant'; text: string }[]>().notNull().default([]),
    revision: integer().notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('core_personal_threads_account_updated_idx').on(table.accountId, table.updatedAt),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_personal_threads_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/** Personal memories and skills only. Employees use their existing tenant tables. */
export const personalNotes = pgTable(
  'personal_notes',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    kind: text({ enum: PERSONAL_NOTE_KINDS }).notNull(),
    name: text().notNull(),
    content: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('core_personal_notes_account_kind_name').on(
      table.accountId,
      table.kind,
      table.name,
    ),
    check('core_personal_notes_kind_check', inList(table.kind, PERSONAL_NOTE_KINDS)),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_personal_notes_account_id_fkey',
    }).onDelete('cascade'),
  ],
);
