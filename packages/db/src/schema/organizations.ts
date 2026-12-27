import { sql } from 'drizzle-orm';
import { jsonb, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { pgTable } from '../table';

/** Settings an organisation's owners and admins change (Settings → File upload, …). */
export interface OrganizationSettings {
  files?: {
    /** Largest upload in MB; at most the deployment's FILES_MAX_SIZE_MB. */
    maxSizeMb?: number;
    /** Allowed types: MIME types (`image/png`), wildcards (`image/*`) or extensions (`.pdf`). Empty: any. */
    allowedTypes?: string[];
  };
  audit?: {
    /** How long audit entries are kept; at most the deployment's AUDIT_RETENTION_DAYS. */
    retentionDays?: number;
  };
  /** Whether erxes support may enter (SaaS): on unless an owner turned it off. */
  supportAccess?: {
    enabled: boolean;
  };
  /** Team chat (Settings › Chat); unset parts follow the defaults. */
  chat?: {
    /** The AI employees that answer in chat; unset: all of them. */
    agentIds?: string[];
    /** Days messages are kept; unset: forever. */
    retentionDays?: number;
  };
}

/**
 * 3.x's "With team member restrictions" (Settings › General): while `enabled`, a member other
 * than an owner sees the records of their own branches and departments and the ones under them,
 * except the members listed for every branch or every department. Plugins apply it to their lists
 * (`units.restrictions`).
 */
export interface MemberRestrictions {
  enabled: boolean;
  /** Members who see every branch. */
  allBranchesUserIds: string[];
  /** Members who see every department. */
  allDepartmentsUserIds: string[];
}

/** A tenant. `id` is permanent; `subdomain` may change, and a deleted one's is free again. */
export const organizations = pgTable(
  'organizations',
  {
    id: text().primaryKey(),
    subdomain: text().notNull(),
    name: text().notNull(),
    /** ISO 3166 alpha-2 (`MN`); null until chosen. */
    country: text(),
    /** ISO 4217 (`MNT`): what new products and invoices are in. */
    currency: text().default('USD').notNull(),
    defaultGatewayId: text(),
    /** ISO 4217 codes besides `currency` it trades in (3.x's deal currencies), in its order. */
    currencies: text()
      .array()
      .default(sql`'{}'::text[]`)
      .notNull(),
    /** IANA (`Asia/Ulaanbaatar`): the wall clock and the day every schedule runs by. */
    timezone: text().default('UTC').notNull(),
    /** Its logo, a public picture of its own (`/core/v1/files/public/<id>`); null shows its initials. */
    logoUrl: text(),
    /** How to reach it, as printed on its documents (3.x's structure phone number and email). */
    phone: text(),
    email: text(),
    settings: jsonb().$type<OrganizationSettings>().default({}).notNull(),
    memberRestrictions: jsonb()
      .$type<MemberRestrictions>()
      .default({ enabled: false, allBranchesUserIds: [], allDepartmentsUserIds: [] })
      .notNull(),
    createdAt: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    updatedAt: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    /** When a member last had it in front of them, to the hour; null: nobody ever did. */
    lastUsedAt: timestamp({ withTimezone: true, mode: 'date' }),
    /**
     * When it was deleted: nobody gets in, and a background job removes it at `purgeAt`.
     * Its subdomain no longer counts as taken in core.
     */
    deletedAt: timestamp({ withTimezone: true, mode: 'date' }),
    /** When a deleted organisation is removed for good; it can be restored until then. */
    purgeAt: timestamp({ withTimezone: true, mode: 'date' }),
    /**
     * The owner who deleted it, a member of it: its owners may restore it. Null on a deleted one:
     * whoever runs the server deleted it, and only they restore it.
     */
    deletedBy: text(),
    /** Why whoever runs the server deleted it, for its owners. */
    deletedReason: text(),
  },
  (table) => [
    uniqueIndex('core_organizations_subdomain_key')
      .on(sql`lower(${table.subdomain})`)
      .where(sql`${table.deletedAt} is null`),
  ],
);
