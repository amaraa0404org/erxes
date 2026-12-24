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

/** How a person signs in: apart from every employer's directory and team record. */
export const accountLogins = pgTable(
  'account_logins',
  {
    accountId: accountIdColumn().primaryKey(),
    email: text().notNull(),
    /** When the person last proved they read this mailbox; null for an address never proved. */
    emailVerifiedAt: timestamp({ withTimezone: true }),
    /** Null for a person who signs in with a code, Google or another method only. */
    passwordHash: text(),
    /** Sealed authenticator secret and one-use recovery code digests. */
    factor: jsonb().$type<{ sealed: string; lastStep: number | null; codes: string[] }>(),
    failedChecks: integer().notNull().default(0),
    blockedUntil: timestamp({ withTimezone: true }),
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

/**
 * Who a person is at a sign-in method (Google, a company's own provider): `subject` never changes
 * there, while the email may. One person per subject, and one subject per method for a person.
 */
export const accountIdentities = pgTable(
  'account_identities',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    method: text().notNull(),
    subject: text().notNull(),
    email: text().notNull(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('core_account_identities_method_subject_key').on(table.method, table.subject),
    uniqueIndex('core_account_identities_account_method_key').on(table.accountId, table.method),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_identities_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/**
 * The one live code emailed to an address, to sign in or sign up. It exists before any account
 * does, so it belongs to no one: only system work reads it.
 */
export const accountCodes = pgTable('account_codes', {
  email: text().primaryKey(),
  codeHash: text().notNull(),
  tries: integer().notNull().default(0),
  /** Codes sent since `windowStartedAt`: an address gets only so many an hour. */
  sent: integer().notNull().default(1),
  windowStartedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  sentAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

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
