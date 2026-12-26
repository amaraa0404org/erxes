import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { accountIdColumn, pgTable } from '../table';
import { accounts } from './accounts';
import { createdAt, updatedAt } from './common';

/**
 * How a person signs in. Better Auth reads and writes these tables, with `accounts` as its users
 * (`betterAuth.ts` in the API maps the names); sessions, identities and the second factor carry
 * the forced `core_account` policy, so the person's own code reads them in `withAccount`.
 */

/** One browser a person is signed in on. Deleting the row signs it out. */
export const accountSessions = pgTable(
  'account_sessions',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    /** What the browser's signed cookie holds. */
    token: text().notNull(),
    /** The sign-in method they came through; null for a password or an emailed code. */
    method: text(),
    /** The site its cookie is for: `erxes`, the sign-in server (`id`) or another app; null: erxes. */
    app: text(),
    /**
     * The session at the sign-in server this one came from. They are one browser: signing out of
     * either ends both. No foreign key, so a parent that expired first leaves its sessions in place.
     */
    parentId: text(),
    ipAddress: text(),
    userAgent: text(),
    /** When this browser last confirmed it is them; null until it did. */
    confirmedAt: timestamp({ withTimezone: true }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    /** Moves as the session is used, every quarter hour. */
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('core_account_sessions_token_key').on(table.token),
    index('core_account_sessions_account_idx').on(table.accountId),
    index('core_account_sessions_parent_idx').on(table.parentId),
    index('core_account_sessions_expires_idx').on(table.expiresAt),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_sessions_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/** The method of a person's own password, among their identities. */
export const PASSWORD_IDENTITY = 'credential';

/**
 * Who a person is at a sign-in method (Google, a company's own provider): `subject` never changes
 * there, while the email may. One person per subject, and one subject per method for a person.
 * Their password is one more, `credential`, with the account's own id as its subject.
 */
export const accountIdentities = pgTable(
  'account_identities',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    method: text().notNull(),
    subject: text().notNull(),
    /** The address the service knows them by; null for the password. */
    email: text(),
    passwordHash: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('core_account_identities_method_subject_key').on(table.method, table.subject),
    uniqueIndex('core_account_identities_account_method_key').on(table.accountId, table.method),
    check(
      'core_account_identities_password_check',
      sql`(${table.method} = ${sql.raw(`'${PASSWORD_IDENTITY}'`)}) = (${table.passwordHash} is not null)`,
    ),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_identities_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/** A person's authenticator app. Their account owes a code from it once `twoFactorEnabled`. */
export const accountTwoFactors = pgTable(
  'account_two_factors',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    /** Encrypted. */
    secret: text().notNull(),
    /** The unused recovery codes, encrypted. */
    backupCodes: text().notNull(),
    /** False until they typed a first code from the app. */
    verified: boolean().notNull().default(false),
    failedVerificationCount: integer().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex('core_account_two_factors_account_key').on(table.accountId),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_two_factors_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/**
 * A passkey: a key pair a person's device or password manager holds, and opens with their finger,
 * face or PIN. This is its public half.
 */
export const accountPasskeys = pgTable(
  'account_passkeys',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    /** What the person calls it; from their device at first. */
    name: text().notNull(),
    /** The name the device knows it by, the same in every sign-in with it. */
    credentialId: text().notNull(),
    publicKey: text().notNull(),
    /** How often it signed, when the device counts: a copy would be behind. */
    counter: bigint({ mode: 'number' }).notNull(),
    /** `singleDevice` or `multiDevice`: whether a password manager carries it to others. */
    deviceType: text().notNull(),
    backedUp: boolean().notNull(),
    /** How the browser reaches it (`internal`, `hybrid`, `usb`…), with commas. */
    transports: text(),
    /** The model of the device or password manager, when it says. */
    aaguid: text(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    uniqueIndex('core_account_passkeys_credential_key').on(table.credentialId),
    index('core_account_passkeys_account_idx').on(table.accountId),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_passkeys_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/**
 * What proves something once: emailed codes (hashed), sign-ins waiting for their second step and
 * authenticator codes already used. Some exist before any account does, so only system work reads them.
 */
export const accountVerifications = pgTable(
  'account_verifications',
  {
    id: text().primaryKey(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('core_account_verifications_identifier_idx').on(table.identifier),
    index('core_account_verifications_expires_idx').on(table.expiresAt),
  ],
);

/**
 * How many codes an address was sent since `windowStartedAt`: it gets only so many an hour,
 * whoever asks. The codes themselves are in `accountVerifications`. Only system work reads it.
 */
export const accountCodes = pgTable('account_codes', {
  email: text().primaryKey(),
  sent: integer().notNull().default(1),
  windowStartedAt: timestamp({ withTimezone: true }).defaultNow().notNull(),
  /** When the last one went out; null once it was used up, so another may follow at once. */
  sentAt: timestamp({ withTimezone: true }).defaultNow(),
});
