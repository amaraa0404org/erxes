import {
  ASSISTANT_AVATAR_BODIES,
  ASSISTANT_AVATAR_COLORS,
  ASSISTANT_AVATAR_EXPRESSIONS,
} from '../assistantEnums';
import { ACCOUNT_EVENT_ACTIONS, LANGUAGES, type NOTIFICATION_DELIVERIES } from '../enums';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  primaryKey,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { accountIdColumn, inList, orgIdColumn, pgTable } from '../table';
import { createdAt, updatedAt } from './common';
import { organizations } from './organizations';
import { type AppearanceChoices } from './users';

/**
 * A person's own account: their profile and preferences, apart from any organisation. They sign
 * in to it (`accountSessions`) and work in the workspaces `accountMembers` lists. Row level security shows a row only to a
 * transaction working for that account (`withAccount`, `app.account_id`); system work sees all.
 * It has no `org_id`, so losing a workspace leaves it in place.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: text().primaryKey(),
    /** The address they sign in with, in lower case. */
    email: text().notNull(),
    /** Whether they proved they read that mailbox. */
    emailVerified: boolean().default(false).notNull(),
    /** Whether signing in also takes a code from their authenticator app. */
    twoFactorEnabled: boolean().default(false).notNull(),
    /**
     * The name others find them by, one of a kind on this server and in lower case
     * (`Username` in the contract). Null until they say who they are.
     */
    username: text(),
    /** Null until the person says who they are, right after signing up. */
    fullName: text(),
    firstName: text(),
    lastName: text(),
    /** Profile picture URL (an uploaded personal avatar or external image address). */
    avatarUrl: text(),
    /** Storage key of the uploaded personal avatar bytes, managed internally by core. */
    avatarKey: text(),
    /** Validated image MIME type of the uploaded personal avatar bytes. */
    avatarContentType: text(),
    /** Personal phone number, optional across workspaces. */
    phone: text(),
    /** Short bio shown across workspaces. */
    description: text(),
    /** Social and website links by name (website, github, twitter, …). */
    links: jsonb().$type<Record<string, string>>().default({}).notNull(),
    /** An IANA time zone (`Asia/Ulaanbaatar`); null follows the browser. */
    timezone: text(),
    /** The interface language; null follows the browser. */
    language: text({ enum: LANGUAGES }),
    appearance: jsonb().$type<AppearanceChoices>().default({}).notNull(),
    /** Emails for the notifications each workspace sends to the inbox and email. */
    notifyByEmail: boolean().default(true).notNull(),
    /** Desktop notifications in this person's browsers. */
    notifyInBrowser: boolean().default(true).notNull(),
    /** Default per-category notification delivery across workspaces. */
    notificationGroups: jsonb()
      .$type<Record<string, (typeof NOTIFICATION_DELIVERIES)[number]>>()
      .default({})
      .notNull(),
    assistantBody: text({ enum: ASSISTANT_AVATAR_BODIES }).default('circle').notNull(),
    assistantColor: text({ enum: ASSISTANT_AVATAR_COLORS }).default('ink').notNull(),
    assistantExpression: text({ enum: ASSISTANT_AVATAR_EXPRESSIONS }).default('neutral').notNull(),
    /** The personal assistant's model, by AI provider and model id; null for the workspace's. */
    assistantProvider: text(),
    assistantModel: text(),
    /** How many workspaces they may own; null for the server's `CORE_WORKSPACES_PER_PERSON`. */
    workspaceLimit: integer(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('core_accounts_email_key').on(table.email),
    // Finds the names that start with what was typed too (`like 'bol%'`), whatever the collation.
    uniqueIndex('core_accounts_username_key').on(table.username.op('text_pattern_ops')),
    check(
      'core_accounts_username_check',
      sql`${table.username} ~ '^[a-z0-9_]+([.][a-z0-9_]+)*$' and char_length(${table.username}) between 3 and 30`,
    ),
    check('core_accounts_language_check', inList(table.language, LANGUAGES)),
    check('core_accounts_workspace_limit_check', sql`${table.workspaceLimit} >= 0`),
    check('core_accounts_timezone_check', sql`char_length(${table.timezone}) <= 64`),
    check(
      'core_accounts_assistant_body_check',
      inList(table.assistantBody, ASSISTANT_AVATAR_BODIES),
    ),
    check(
      'core_accounts_assistant_color_check',
      inList(table.assistantColor, ASSISTANT_AVATAR_COLORS),
    ),
    check(
      'core_accounts_assistant_expression_check',
      inList(table.assistantExpression, ASSISTANT_AVATAR_EXPRESSIONS),
    ),
    check(
      'core_accounts_assistant_provider_check',
      sql`${table.assistantProvider} ~ '^[a-z0-9][a-z0-9-]{0,31}$'`,
    ),
    check(
      'core_accounts_assistant_model_check',
      sql`(${table.assistantProvider} is null) = (${table.assistantModel} is null) and char_length(${table.assistantModel}) <= 200`,
    ),
  ],
);

/**
 * The workspaces a person works in: their member in each. A membership holds only at
 * `sessionVersion`, so disabling the member or resetting their sign-in there ends it at once; it
 * comes back when the person, whose email is proved, signs in again and the member is active.
 */
export const accountMembers = pgTable(
  'account_members',
  {
    orgId: orgIdColumn(),
    userId: text().notNull(),
    accountId: text().notNull(),
    sessionVersion: integer().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.orgId, table.userId], name: 'core_account_members_pkey' }),
    uniqueIndex('core_account_members_org_account_key').on(table.orgId, table.accountId),
    // A person's memberships, read across organisations by system work.
    index('core_account_members_account_idx').on(table.accountId),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: 'core_account_members_org_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_members_account_id_fkey',
    }).onDelete('cascade'),
  ],
);

/**
 * A personal account's own log: what changed and from where, never the values.
 * Append-only.
 */
export const accountEvents = pgTable(
  'account_events',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    action: text({ enum: ACCOUNT_EVENT_ACTIONS }).notNull(),
    metadata: jsonb().$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index('core_account_events_account_created_idx').on(
      table.accountId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    check('core_account_events_action_check', inList(table.action, ACCOUNT_EVENT_ACTIONS)),
    foreignKey({
      columns: [table.accountId],
      foreignColumns: [accounts.id],
      name: 'core_account_events_account_id_fkey',
    }).onDelete('cascade'),
  ],
);
