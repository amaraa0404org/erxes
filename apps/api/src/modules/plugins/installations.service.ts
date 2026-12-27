import {
  type Caller,
  caller,
  type Db,
  db,
  pluginInstallations,
  plugins,
  pluginVersions,
  requestOrgId,
  users,
} from '@erxes/core-db';
import { and, eq, ne, or, type SQL, sql } from 'drizzle-orm';
import { wholeList } from '~/lib/keyset';
import { oneRow } from '~/lib/rows';
import { can, fromBrowser, refuseKeyCall } from '~/http/access';
import { fail } from '~/http/errors';
import { decidePluginKey } from '~/http/keyRules';
import { signJwt } from '~/lib/signing';
import { recordAudit } from '~/modules/audit/audit.service';
import { syncPluginDataFields } from '~/modules/dataExtensions/pluginFieldSync';
import { grantDefaultPermissions } from '~/modules/roles/defaultGrants';
import { licenseAccess, stricter } from '~/modules/license/license';
import { unpaidGraceDays } from '~/modules/organizations/serverRules';
import { accessOfPlugin, planClaimsOf } from '~/modules/plans/access';
import { assertPluginInPlan, entitlementsOf } from '~/modules/plans/entitlements';
import { textArray } from '@erxes/plugin-sdk/filter';
import { accessHere } from './pluginAccess';
import { visiblePlugins } from './pluginAudience';
import { installedPlugin } from './installedPlugin';
import {
  installedManifest,
  isNewestHere,
  itsVersion,
  newestVersion,
  offeredManifest,
  pluginRun,
} from './installedVersion';
import { installJobs, queueInstallJobs } from './pluginJobs';
import { requestedScopes, scopesIn, sitesIn } from './requestedScopes';

/** Plugin UI tokens: a member's session for one plugin's API. */
const PLUGIN_SESSION_TTL_SECONDS = 5 * 60;
const PLUGIN_SESSION_TYP = 'erxes-plugin-session+jwt';

const isInstalled = sql`coalesce(${pluginInstallations.status} = 'active', false)`;

/** What it asks for in the version offered here: a newer one than runs, when that asks for more. */
const requested = scopesIn(offeredManifest);
const requestedSites = sitesIn(offeredManifest);

/** One its extension stopped, where it is installed: its frame says so, rather than the menu losing it. */
const stopped = sql<boolean>`${plugins.status} <> 'active' and ${plugins.publisher} is not null
  and ${isInstalled}`;

/** Plugins with this organisation's installation, as members see them. */
const selectPlugins = (client: Db, where?: SQL) =>
  client
    .select({
      name: plugins.name,
      publisher: plugins.publisher,
      /** The one that runs here; before it does, the one that would. */
      manifest: sql<
        typeof plugins.$inferSelect.manifest
      >`case when ${isInstalled} then ${installedManifest} else ${offeredManifest} end`,
      installation: {
        status: pluginInstallations.status,
        statusReason: pluginInstallations.statusReason,
        grantedScopes: pluginInstallations.grantedScopes,
        grantedSites: pluginInstallations.grantedSites,
        installedAt: pluginInstallations.installedAt,
      },
      requestedScopes: requested,
      requestedSites,
      needsApproval: sql<boolean>`${plugins.status} = 'active' and ${isInstalled}
        and not coalesce(${requested} <@ ${pluginInstallations.grantedScopes}
          and (${plugins.publisher} is null or ${requestedSites} <@ ${pluginInstallations.grantedSites}), true)`,
      stopped,
      byLink: sql<boolean>`${plugins.audience} = 'link'`,
    })
    .from(plugins)
    .leftJoin(pluginInstallations, eq(pluginInstallations.plugin, plugins.name))
    .leftJoin(pluginVersions, itsVersion)
    .leftJoin(newestVersion, isNewestHere(client))
    .where(where);

const shownPlugin = async (client: Db, name: string) =>
  oneRow(await selectPlugins(client, eq(plugins.name, name)).limit(1));

export const listPlugins = async () => ({
  data: await wholeList((limit) =>
    selectPlugins(db(), and(or(eq(plugins.status, 'active'), stopped), visiblePlugins(db())))
      .orderBy(plugins.name)
      .limit(limit),
  ),
});

const notFound = () => fail('PLUGIN_NOT_FOUND', 'No such plugin');

/** One plugin, for whoever has its link too. */
export const getPlugin = async (name: string) => {
  const [plugin] = await selectPlugins(
    db(),
    and(
      eq(plugins.name, name),
      or(eq(plugins.status, 'active'), stopped),
      visiblePlugins(db(), { byName: true }),
    ),
  ).limit(1);

  if (!plugin) throw notFound();

  return plugin;
};

/** A plugin the caller may know of, with the manifest offered here; `where` says in which state. */
const pluginOrThrow = async (client: Db, name: string, where: SQL | undefined) => {
  const [found] = await client
    .select({ plugin: plugins, manifest: offeredManifest, access: accessHere(client) })
    .from(plugins)
    .leftJoin(pluginInstallations, eq(pluginInstallations.plugin, plugins.name))
    .leftJoin(newestVersion, isNewestHere(client))
    .where(and(eq(plugins.name, name), where, visiblePlugins(client, { byName: true })))
    .limit(1);

  if (!found) throw notFound();

  return { ...found.plugin, manifest: found.manifest, access: found.access };
};

/** What an install or approval was shown. */
interface Seen {
  scopes?: string[];
  sites?: string[];
}

/**
 * The version, scopes and sites an install grants: what the plugin asks for, and of that only
 * what the person saw, so a version that arrives in between gets nothing they didn't say yes to. A
 * plugin of somebody else's needs a person who saw them, not a key or an agent.
 */
const toGrant = (row: typeof plugins.$inferSelect, seen: Seen) => {
  const scopes = requestedScopes(row);

  if (row.publisher && !(seen.scopes && fromBrowser(caller('user')))) {
    throw fail('NOT_ALLOWED', 'Install this plugin on the Marketplace');
  }

  return {
    grantedScopes: seen.scopes ? scopes.filter((scope) => seen.scopes?.includes(scope)) : scopes,
    // Core tells the sites only to a plugin an extension keeps, which runs in one version here.
    ...(row.publisher && {
      version: row.manifest?.version ?? null,
      grantedSites: (row.manifest?.network ?? []).filter((site) => seen.sites?.includes(site)),
    }),
  };
};

/** Installs a plugin, or gives it the version, scopes and sites it waits for. */
export const installPlugin = async ({ name, ...seen }: Seen & { name: string }) => {
  const { userId } = caller('user');
  const tx = db();

  // Waits for a plugin that starts to need access: this workspace has it before that, or is refused.
  await tx.select({ name: plugins.name }).from(plugins).where(eq(plugins.name, name)).for('share');

  const row = await pluginOrThrow(tx, name, eq(plugins.status, 'active'));

  await assertPluginInPlan(requestOrgId(), row);

  const granted = toGrant(row, seen);

  const [before] = await tx
    .select()
    .from(pluginInstallations)
    .where(eq(pluginInstallations.plugin, name))
    .limit(1);

  const installed = oneRow(
    await tx
      .insert(pluginInstallations)
      .values({
        plugin: name,
        ...granted,
        installedBy: userId,
      })
      .onConflictDoUpdate({
        target: [pluginInstallations.orgId, pluginInstallations.plugin],
        set: {
          status: 'active',
          statusReason: null,
          ...granted,
          installedBy: userId,
          updatedAt: sql`now()`,
          installedAt: before?.status === 'active' ? before.installedAt : sql`now()`,
        },
      })
      .returning({ orgId: pluginInstallations.orgId, updatedAt: pluginInstallations.updatedAt }),
  );

  await syncPluginDataFields(tx, name, row.manifest?.fields);

  if (before?.status !== 'active') {
    await grantDefaultPermissions(tx, name, row.manifest?.permissionSets);
    await tx
      .update(users)
      .set({ status: 'active', offWithPlugin: false, updatedAt: sql`now()` })
      .where(and(eq(users.plugin, name), eq(users.offWithPlugin, true)));
  }

  await queueInstallJobs(tx, name, installJobs(row.manifest), [installed]);

  await recordAudit(tx, {
    action: before?.status === 'active' ? 'plugin.scopes_approved' : 'plugin.installed',
    targetType: 'plugin',
    targetId: name,
    targetLabel: row.manifest?.title ?? name,
    changes: {
      scopes: [before?.status === 'active' ? before.grantedScopes : [], granted.grantedScopes],
      ...(granted.grantedSites && {
        sites: [before?.status === 'active' ? before.grantedSites : [], granted.grantedSites],
      }),
    },
  });

  return shownPlugin(tx, name);
};

/**
 * Turns the plugin off in this organisation, its bots too, and records it; false when it was
 * never installed. Its tokens stop working on the next request.
 */
export const turnOff = async (
  tx: Db,
  row: Pick<typeof plugins.$inferSelect, 'name' | 'manifest'>,
  statusReason?: string,
) => {
  const [installation] = await tx
    .update(pluginInstallations)
    .set({ status: 'disabled', ...(statusReason && { statusReason }), updatedAt: sql`now()` })
    .where(eq(pluginInstallations.plugin, row.name))
    .returning();

  if (!installation) return false;

  const bots = await tx
    .update(users)
    .set({
      status: 'disabled',
      offWithPlugin: true,
      sessionVersion: sql`${users.sessionVersion} + 1`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(users.plugin, row.name), ne(users.status, 'disabled')))
    .returning({ id: users.id });

  await recordAudit(tx, {
    action: 'plugin.uninstalled',
    targetType: 'plugin',
    targetId: row.name,
    targetLabel: row.manifest?.title ?? row.name,
    ...(bots.length ? { metadata: { botsDisabled: bots.map((bot) => bot.id) } } : {}),
  });

  return true;
};

/** Uninstalls: tokens stop working on the next request. Data stays in the plugin. */
export const uninstallPlugin = async (name: string) => {
  const tx = db();

  const row = await pluginOrThrow(tx, name, or(eq(plugins.status, 'active'), stopped));

  if (!(await turnOff(tx, row))) throw fail('NOT_INSTALLED', `${name} is not installed`);

  return shownPlugin(tx, name);
};

/** The member's permissions within this plugin (`hr.leave.approve`, …), for its API to check. */
export const pluginPermissionsOf = (
  manifest: { permissions?: { action: string }[] | undefined } | null | undefined,
  who: Extract<Caller, { type: 'user' }>,
) =>
  (manifest?.permissions ?? [])
    .map((permission) => permission.action)
    .filter((action) => can(who, action));

/**
 * A member's 5-minute token for one plugin's API:the plugin verifies it with
 * core's public keys (JWKS), never sees core's session cookie, and can't use
 * it anywhere else (`aud` is the plugin). An API key gets one for a plugin it opens, with
 * its maker's actions there at most; a read-only key's token says `read_only`, so the
 * plugin refuses changes (`canChange()`). An agent acting for a member signs that member as
 * `sub`, with what both allow, and names its key in `agentKey`.
 */
export const pluginSession = async (name: string) => {
  const me = caller('user');
  const orgId = requestOrgId();

  if (me.key) {
    const decision = decidePluginKey(me.key, name);

    if (!decision.allowed) throw await refuseKeyCall(me.key.id, 'plugins.session', decision);
  }

  const plugin = await installedPlugin(db(), name);

  if (!plugin) throw fail('NOT_INSTALLED', `${name} is not installed in this organisation`);

  // On a plan: the plugin's tier and bundles here (gate Plus/Pro features) and whether it may change anything.
  const plan = await entitlementsOf(orgId);
  const planAccess = accessOfPlugin(plan, plugin, await unpaidGraceDays());

  if (planAccess === 'off') throw fail('NOT_IN_PLAN', `${name} is not in your plan`);

  // Self-hosted: a plugin that needs an erxes license runs only where it names the plugin.
  const licensed = await licenseAccess(name, plugin.manifest);

  if (licensed === 'off')
    throw fail('NOT_IN_PLAN', `${name} needs an erxes license for this server`);

  const access = me.key?.plugins[name] === 'read' ? 'read_only' : stricter(planAccess, licensed);

  const permissions = pluginPermissionsOf(plugin.manifest, me);

  const token = await signJwt(
    {
      org: orgId,
      role: me.role,
      permissions,
      ...planClaimsOf(plan, name),
      access,
      support: me.support === true,
      ...pluginRun(plugin),
      ...(me.onBehalfOf && me.apiKeyId ? { agentKey: me.apiKeyId } : {}),
    },
    {
      typ: PLUGIN_SESSION_TYP,
      audience: name,
      subject: me.userId,
      expiresInSeconds: PLUGIN_SESSION_TTL_SECONDS,
    },
  );

  return {
    token,
    expiresAt: new Date(Date.now() + PLUGIN_SESSION_TTL_SECONDS * 1000).toISOString(),
    apiUrl: plugin.manifest?.api?.url ?? null,
  };
};

/** Live signals to the plugin's open UIs (sent on commit, like core's). */
export const pluginSignal = async (input: { topics: string[]; userIds?: string[] }) => {
  if (input.topics.length)
    await db().execute(
      sql`select core_live_signal(${requestOrgId()}, ${caller('plugin').plugin}, topic, ${input.userIds?.length ? textArray(input.userIds) : sql`null::text[]`}) from unnest(${textArray(input.topics)}) as topic`,
    );

  return { ok: true as const };
};
