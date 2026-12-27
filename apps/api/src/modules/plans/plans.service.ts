import type { PluginPlan, SubscriptionInfo } from '@erxes/core-contract';
import {
  caller,
  type Db,
  pluginInstallations,
  plugins,
  requestOrgId,
  scopedOrgId,
  withOrg,
} from '@erxes/core-db';
import { eq, isNull } from 'drizzle-orm';
import { config } from '~/config';
import { planSource } from '~/extensions/extensions';
import { fromBrowser } from '~/http/access';
import { fail } from '~/http/errors';
import { isModelSelectionLocked } from '~/modules/assistant/locked';
import { ownersOf } from '~/modules/organizations/owners';
import { unpaidGraceDays } from '~/modules/organizations/serverRules';
import {
  accessOf,
  type EntitlementRow,
  organizationDisabled,
  planOfPlugin,
  readOnlyUntil,
} from './access';
import { entitlementsOf } from './entitlements';
import { requireOpenToPrograms } from './programs';

/** What members still reach in a closed organisation: why, the pages that reopen it, signing out. */
const CLOSED_ALLOWED = [
  /^\/plan$/,
  /^\/extensions\/slots$/,
  /^\/x\//,
  /^\/workspaces$/,
  /^\/auth\/me$/,
  /^\/auth\/sign-out$/,
];

/** Shows the page before a plan was ever read, without what the plan decides (`startRouter`). */
const PAGE_START = '/start';

interface GuardedRequest {
  method: string;
  path: string;
}

/** Why the organisation's standing refuses this request, or null. */
const refusalOf = async (req: GuardedRequest, row: EntitlementRow | null) => {
  const who = caller();

  if (
    organizationDisabled(row) &&
    !(who.type === 'user' && CLOSED_ALLOWED.some((pattern) => pattern.test(req.path)))
  ) {
    return fail('ORGANIZATION_DISABLED', 'This workspace is closed');
  }

  if (who.type !== 'plugin') return null;

  const access = who.access ?? accessOf(row, who.plugin, await unpaidGraceDays());

  if (access === 'off')
    return fail('NOT_IN_PLAN', `${who.plugin} is not in this organisation's plan`);

  if (access === 'read_only' && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return fail('READ_ONLY', `${who.plugin} left the plan: read-only until it is bought again`);
  }

  return null;
};

/**
 * After authentication: a closed organisation (`inactive` or `suspended`)
 * lets no member or plugin in, and answers an API key or a connected app as it does every
 * program outside (`requireOpenToPrograms`); a plugin that is `off` is refused, and a
 * `read_only` one can read but not change anything in core (402).
 */
export const standingGuard = async (
  req: GuardedRequest,
  _res: unknown,
  next: (error?: unknown) => void,
) => {
  const who = caller();
  const orgId = (who.type === 'user' || who.type === 'plugin') && scopedOrgId();

  if (!orgId) return next();

  if (who.type === 'user' && !fromBrowser(who)) {
    await requireOpenToPrograms(orgId);

    return next();
  }

  const plan = await (req.path === PAGE_START ? entitlementsOf(orgId, 0) : entitlementsOf(orgId));
  const refusal = await refusalOf(req, plan);

  return refusal ? next(refusal) : next();
};

const pluginRows = async (client: Db) => {
  const registered = await client
    .select({ name: plugins.name, manifest: plugins.manifest })
    .from(plugins)
    .where(isNull(plugins.publisher));

  const active = await client
    .select({ plugin: pluginInstallations.plugin })
    .from(pluginInstallations)
    .where(eq(pluginInstallations.status, 'active'));

  return {
    titles: new Map(registered.map((item) => [item.name, item.manifest?.title ?? item.name])),
    active: new Set(active.map((item) => item.plugin)),
  };
};

/** Each plugin the organisation has, had until lately, or lost: its tier, status and access. */
const planPlugins = async (client: Db, row: EntitlementRow | null) => {
  const { titles, active } = await pluginRows(client);
  const grace = await unpaidGraceDays();

  const codes = new Set([
    ...(row?.plugins ?? []).map((plugin) => plugin.code),
    ...Object.keys(row?.lapsed ?? {}),
  ]);

  return [...codes].map((code) => {
    const entry = row?.plugins.find((plugin) => plugin.code === code);
    const access = accessOf(row, code, grace);

    return {
      code,
      title: titles.get(code) ?? code,
      tier: entry?.tier ?? null,
      status: entry?.status ?? null,
      access,
      readOnlyUntil:
        access === 'read_only' ? (readOnlyUntil(row, code, grace)?.toISOString() ?? null) : null,
      installed: active.has(code),
    };
  });
};

/** The roles that read why the organisation is closed. */
const RUN_IT = new Set(['owner', 'admin']);

/** The member's plan: reads the plan source first if needed, then the plugins in a short scope. */
export const subscriptionInfo = async (): Promise<SubscriptionInfo> => {
  const orgId = requestOrgId();
  const who = caller();
  const row = await entitlementsOf(orgId);
  const planned = planSource() !== null;
  const asks = organizationDisabled(row) && who.type === 'user' && who.role !== 'owner';

  return {
    saas: planned,
    pluginsManaged: planned || config.plugins.autoInstall,
    aiManaged: Boolean(config.erxes.aiToken),
    aiLocked: isModelSelectionLocked(),
    organizationStatus: row?.orgStatus ?? 'active',
    closedReason: who.type === 'user' && RUN_IT.has(who.role) ? (row?.closedReason ?? null) : null,
    owners: asks ? await withOrg(orgId, (tx) => ownersOf(tx, orgId)) : [],
    plugins: planned ? await withOrg(orgId, (tx) => planPlugins(tx, row)) : [],
    checkedAt: planned ? (row?.fetchedAt?.toISOString() ?? null) : null,
  };
};

export const pluginPlan = async (): Promise<PluginPlan> => {
  const { plugin, access: itsAccess } = caller('plugin');
  const row = await entitlementsOf(requestOrgId());
  const plan = planOfPlugin(row, plugin);
  const grace = await unpaidGraceDays();
  const access = itsAccess ?? accessOf(row, plugin, grace);

  return {
    ...plan,
    status: plan.saas ? (row?.plugins.find((item) => item.code === plugin)?.status ?? null) : null,
    access,
    readOnlyUntil:
      access === 'read_only' ? (readOnlyUntil(row, plugin, grace)?.toISOString() ?? null) : null,
  };
};
