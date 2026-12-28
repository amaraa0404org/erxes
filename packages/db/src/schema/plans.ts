import type { ENTITLEMENT_STATUSES, PLUGIN_TIERS } from '../enums';
import { ORGANIZATION_STATUSES } from '../enums';
import { check, foreignKey, jsonb, text, timestamp } from 'drizzle-orm/pg-core';
import { inList, pgTable } from '../table';
import { organizations } from './organizations';

const timestamptz = () => timestamp({ withTimezone: true, mode: 'date' });

/** One plugin in the organisation's plan: its tier and billing status (`canceling` ends at `endsAt`). */
export interface EntitledPlugin {
  code: string;
  tier: (typeof PLUGIN_TIERS)[number];
  status: (typeof ENTITLEMENT_STATUSES)[number];
  endsAt?: string | null;
}

/**
 * The organisation's standing on this server: whether it is open, and what the plan source (an
 * extension's `plans`) last said it has, kept here so an outage there never locks anyone out. No
 * row: open, and not read yet.
 */
export const entitlements = pgTable(
  'entitlements',
  {
    orgId: text().primaryKey(),
    /** `inactive` / `suspended` keep everyone out. */
    orgStatus: text({ enum: ORGANIZATION_STATUSES }).default('active').notNull(),
    /** Why it is closed, as its owners were told; null while it is open. */
    closedReason: text(),
    /** Since when it is closed: Postgres sets and clears it with `org_status` (drizzle/0237). */
    closedAt: timestamptz(),
    plugins: jsonb().$type<EntitledPlugin[]>().default([]).notNull(),
    /** One code per live bundle item (`business-school-10-people`); a bundle bought twice is listed twice. */
    bundles: jsonb().$type<string[]>().default([]).notNull(),
    /** Plugins that left the plan, and when: read-only for the grace period, then turned off. */
    lapsed: jsonb().$type<Record<string, string>>().default({}).notNull(),
    /** When the plan was last read; null before the first time. */
    fetchedAt: timestamptz(),
    /** The last fetch that failed (the stored answer stays in force). */
    lastError: text(),
  },
  (table) => [
    check('core_entitlements_org_status_check', inList(table.orgStatus, ORGANIZATION_STATUSES)),
    foreignKey({
      columns: [table.orgId],
      foreignColumns: [organizations.id],
      name: 'core_entitlements_org_id_fkey',
    }).onDelete('cascade'),
  ],
);

/**
 * Ids of what a signature alone no longer opens: single-use links already used (erxes support's)
 * and members' sessions signed out. Rows go once theirs would have expired anyway. Deployment-wide
 * (no organisation): no row level security.
 */
export const usedTokens = pgTable('used_tokens', {
  jti: text().primaryKey(),
  usedAt: timestamptz().defaultNow().notNull(),
  expiresAt: timestamptz().notNull(),
});
