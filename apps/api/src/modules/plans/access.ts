import type { PluginAccess } from '@erxes/core-contract';
import type { entitlements } from '@erxes/core-db';
import { planSource } from '~/extensions/extensions';

export type EntitlementRow = typeof entitlements.$inferSelect;

/** Why an installation is off when the plugin left the plan (on again when it's bought again). */
export const NOT_IN_PLAN = 'Not in your plan';

const DAY = 24 * 60 * 60 * 1000;

/** The organisation is turned off (`inactive` or `suspended`): nobody gets in. */
export const organizationDisabled = (row: EntitlementRow | null | undefined) =>
  Boolean(row && row.orgStatus !== 'active');

/**
 * Until when a plugin that left the plan stays readable. `graceDays` is the rules'
 * `unpaidGraceDays` (`currentServerRules`).
 */
export const readOnlyUntil = (
  row: EntitlementRow | null | undefined,
  code: string,
  graceDays: number,
): Date | null => {
  const since = row?.lapsed[code];

  return since ? new Date(new Date(since).getTime() + graceDays * DAY) : null;
};

/** The organisation's plan as last read; null where plugins need none, and before the first read. */
const readPlan = (row: EntitlementRow | null | undefined) =>
  planSource() && row?.fetchedAt ? row : null;

/**
 * What a plugin may do in an organisation, from what the plan source last said:
 * in the plan → `full` (`warning` while a payment retries or the plugin ends
 * at period end); left the plan → `read_only` for the grace days, then
 * `off`; never had it → `off`. Without a plan source, and before an
 * organisation's plan is read, `full`.
 */
export const accessOf = (
  row: EntitlementRow | null | undefined,
  code: string,
  graceDays: number,
  now = new Date(),
): PluginAccess => {
  const plan = readPlan(row);

  if (!plan) return 'full';

  const entry = plan.plugins.find((plugin) => plugin.code === code);

  if (entry) return entry.status === 'active' ? 'full' : 'warning';

  const until = readOnlyUntil(plan, code, graceDays);

  return until && until > now ? 'read_only' : 'off';
};

/**
 * `accessOf` for a plugin of the registry. The plan sells the server's own; one an extension keeps
 * is never in it: its extension says what it may do here (`accessHere`).
 */
export const accessOfPlugin = (
  row: EntitlementRow | null | undefined,
  plugin: { name: string; publisher: string | null; access: PluginAccess },
  graceDays: number,
): PluginAccess => (plugin.publisher ? plugin.access : accessOf(row, plugin.name, graceDays));

/**
 * The plan a plugin learns from `saas.pluginPlan` and from its session and call tokens: its tier
 * and the bundle codes the organisation has, one per bundle bought. Without a plan source:
 * everything, as Pro, and no bundles.
 */
export const planOfPlugin = (row: EntitlementRow | null | undefined, code: string) => {
  const plan = readPlan(row);

  return {
    saas: Boolean(planSource()),
    tier: plan
      ? (plan.plugins.find((plugin) => plugin.code === code)?.tier ?? null)
      : ('pro' as const),
    bundles: plan?.bundles ?? [],
  };
};

/**
 * `planOfPlugin` as tokens carry it. Plugins verify tokens with the SDK they were built with, and
 * one from before Starter refuses a tier it doesn't know: Starter is signed as `free` with
 * `starter: true`, which newer SDKs read as Starter.
 */
export const planClaimsOf = (row: EntitlementRow | null | undefined, code: string) => {
  const plan = planOfPlugin(row, code);

  return plan.tier === 'starter' ? { ...plan, tier: 'free' as const, starter: true } : plan;
};
