import {
  ENTITLEMENT_STATUSES,
  ORGANIZATION_STATUSES,
  PLUGIN_ACCESS,
  PLUGIN_TIERS,
} from '@erxes/core-db/enums';
import { oc } from '@orpc/contract';
import { COMMON_ERRORS, ERRORS } from './errors';
import { z } from 'zod';
import { User } from './users';

/**
 * The plugin tiers, lowest first. erxes.io's lowest is Free, never billed; new.erxes.io has no Free
 * and bills Starter instead. Both sell Plus and Pro.
 */
export const PluginTier = z.enum(PLUGIN_TIERS);

export type PluginTier = z.infer<typeof PluginTier>;

export const EntitlementStatus = z.enum(ENTITLEMENT_STATUSES);

export const PluginAccess = z.enum(PLUGIN_ACCESS);

export type PluginAccess = z.infer<typeof PluginAccess>;

export const OrganizationStatus = z.enum(ORGANIZATION_STATUSES);

export const SubscriptionInfo = z.object({
  /** A plan decides which plugins the organisation has. False: it has them all, with no tiers. */
  saas: z.boolean(),
  /**
   * The server (`PLUGINS_AUTO_INSTALL`) or the plan installs the plugins and grants what they ask
   * for: there is nothing to install or approve.
   */
  pluginsManaged: z.boolean(),
  /** Erxes AI runs on the server's own account: nobody connects an AI provider. */
  aiManaged: z.boolean(),
  aiLocked: z.boolean(),
  /** Anything but `active` keeps everyone out. */
  organizationStatus: OrganizationStatus,
  /** Why it is closed, for its owners and admins; null to everybody else. */
  closedReason: z.string().nullable(),
  /** Whom to ask while it is closed; empty while it is open, and for an owner. */
  owners: z.array(User.pick({ id: true, fullName: true, email: true, avatarUrl: true })),
  plugins: z.array(
    z.object({
      code: z.string(),
      title: z.string(),
      tier: PluginTier.nullable(),
      status: EntitlementStatus.nullable(),
      access: PluginAccess,
      /** Read-only until then, then off (if it isn't bought again). */
      readOnlyUntil: z.iso.datetime().nullable(),
      installed: z.boolean(),
    }),
  ),
  /** When the plan was last read. */
  checkedAt: z.iso.datetime().nullable(),
});

export type SubscriptionInfo = z.infer<typeof SubscriptionInfo>;

/** For a plugin: its tier here (gate Plus/Pro features with it) and what it may do. Without plans: `pro`, `full`. */
export const PluginPlan = z.object({
  saas: z.boolean(),
  tier: PluginTier.nullable(),
  status: EntitlementStatus.nullable(),
  access: PluginAccess,
  readOnlyUntil: z.iso.datetime().nullable(),
  /**
   * The bundle codes the organisation has, one per bundle bought (`business-school-10-people`
   * twice when bought twice). Empty without plans.
   */
  bundles: z.array(z.string()),
});

export type PluginPlan = z.infer<typeof PluginPlan>;

const { LIMIT_EXCEEDED } = ERRORS;

/** What these procedures answer with besides the common errors. */
const base = oc.errors({ ...COMMON_ERRORS, LIMIT_EXCEEDED });

export const saasContract = {
  plan: base
    .route({
      method: 'GET',
      path: '/plan',
      summary: 'Get the subscription plan',
      description: "The organisation's subscription: each plugin's tier, status and access",
    })
    .output(SubscriptionInfo),
  pluginPlan: base
    .route({
      method: 'GET',
      path: '/plan/plugin',
      summary: 'Get a plugin’s plan',
      description: 'For the calling plugin: its tier and what it may do (read-only, off)',
    })
    .output(PluginPlan),
};
