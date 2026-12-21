import {
  ASSISTANT_AVATAR_BODIES,
  ASSISTANT_AVATAR_COLORS,
  ASSISTANT_AVATAR_EXPRESSIONS,
} from '../assistantEnums';
import {
  ACCOUNT_EVENT_ACTIONS,
  ACCOUNT_MEMBER_KINDS,
  LANGUAGES,
  type NOTIFICATION_DELIVERIES,
} from '../enums';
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
 * A person's own account: their profile and preferences, apart from any organisation. Members
 * reach it through `accountMembers`, never by email. Row level security shows a row only to a
 * transaction working for that account (`withAccount`, `app.account_id`); system work sees all.
 * It has no `org_id`, so losing a workspace leaves it in place.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: text().primaryKey(),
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
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    check('core_accounts_language_check', inList(table.language, LANGUAGES)),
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
 * Which members reach which account. A member gets its `own` account on first use; a linked
 * member may be given another's account (`joined`) by an explicit share. Either holds only at
 * `sessionVersion`: a reset, disable or enable of the member ends it, and changes made from
 * the member's own session (a password change, two-factor sign-in, sign-out everywhere) carry it
 * over. An account has at most one member per organisation.
 */
export const accountMembers = pgTable(
  'account_members',
  {
    orgId: orgIdColumn(),
    userId: text().notNull(),
    accountId: text().notNull(),
    kind: text({ enum: ACCOUNT_MEMBER_KINDS }).notNull(),
    sessionVersion: integer().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({
      columns: [table.orgId, table.userId, table.kind],
      name: 'core_account_members_pkey',
    }),
    uniqueIndex('core_account_members_org_account_key').on(table.orgId, table.accountId),
    // An account's members, read across organisations by system work.
    index('core_account_members_account_idx').on(table.accountId),
    check('core_account_members_kind_check', inList(table.kind, ACCOUNT_MEMBER_KINDS)),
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
 * A personal account's own log: what changed and which member did it, never the values. Its
 * organisation id is plain text, so the entry outlives the workspace. Append-only.
 */
export const accountEvents = pgTable(
  'account_events',
  {
    id: text().primaryKey(),
    accountId: accountIdColumn(),
    action: text({ enum: ACCOUNT_EVENT_ACTIONS }).notNull(),
    actorOrgId: text(),
    actorUserId: text(),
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
