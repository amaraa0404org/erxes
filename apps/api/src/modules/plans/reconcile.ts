import { type Db, pluginInstallations, plugins } from '@erxes/core-db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { inOrder } from '~/lib/sequence';
import { syncPluginDataFields } from '~/modules/dataExtensions/pluginFieldSync';
import { unpaidGraceDays } from '~/modules/organizations/serverRules';
import { installJobs, queueInstallJobs } from '~/modules/plugins/pluginJobs';
import { requestedScopes } from '~/modules/plugins/requestedScopes';
import { grantDefaultPermissions } from '~/modules/roles/defaultGrants';
import { accessOf, type EntitlementRow, NOT_IN_PLAN } from './access';

type Change = 'installed' | 'resumed' | 'removed';

/** What a plugin's access asks of its installation, if anything. */
const changeOf = (
  access: ReturnType<typeof accessOf>,
  installation: typeof pluginInstallations.$inferSelect | undefined,
): Change | null => {
  const inPlan = access === 'full' || access === 'warning';

  if (inPlan && !installation) return 'installed';

  if (inPlan && installation?.status === 'disabled' && installation.statusReason === NOT_IN_PLAN)
    return 'resumed';

  if (access === 'off' && installation?.status === 'active') return 'removed';

  return null;
};

/** Turns installations on or off, in one update. */
const setStatus = async (
  tx: Db,
  list: { name: string }[],
  status: { status: 'active' | 'disabled'; statusReason: string | null },
) => {
  if (!list.length) return;

  await tx
    .update(pluginInstallations)
    .set({ ...status, updatedAt: sql`now()` })
    .where(
      inArray(
        pluginInstallations.plugin,
        list.map((plugin) => plugin.name),
      ),
    );
};

/**
 * Plugins follow their access: in the plan and not installed → installed
 * (with the scopes they ask for); `off` → turned off with `NOT_IN_PLAN`
 * (data kept, tokens refused); bought again → on again. Read-only plugins
 * stay installed (their tokens can still read). Ones the owner uninstalled
 * stay uninstalled. Plugins an extension keeps are in no plan: left as they are.
 */
export const reconcilePlugins = async (tx: Db, row: EntitlementRow, now = new Date()) => {
  const registered = await tx
    .select({ name: plugins.name, manifest: plugins.manifest })
    .from(plugins)
    .where(and(eq(plugins.status, 'active'), isNull(plugins.publisher)));

  const installed = new Map(
    (await tx.select().from(pluginInstallations)).map((item) => [item.plugin, item]),
  );

  const graceDays = await unpaidGraceDays();

  const changes = registered.flatMap((plugin) => {
    const change = changeOf(accessOf(row, plugin.name, graceDays, now), installed.get(plugin.name));

    return change ? [{ plugin, change }] : [];
  });

  const named = (change: Change) =>
    changes.filter((item) => item.change === change).map((item) => item.plugin);

  const toInstall = named('installed');

  const made = toInstall.length
    ? await tx
        .insert(pluginInstallations)
        .values(
          toInstall.map((plugin) => ({
            plugin: plugin.name,
            grantedScopes: requestedScopes(plugin),
          })),
        )
        .onConflictDoNothing()
        .returning({
          orgId: pluginInstallations.orgId,
          plugin: pluginInstallations.plugin,
          updatedAt: pluginInstallations.updatedAt,
        })
    : [];

  // As an owner installing it: the plugin's `onInstall` jobs run (a copy of core's branches).
  await inOrder(toInstall, (plugin) =>
    queueInstallJobs(
      tx,
      plugin.name,
      installJobs(plugin.manifest),
      made.filter((installation) => installation.plugin === plugin.name),
    ),
  );

  await inOrder(toInstall, async (plugin) => {
    await syncPluginDataFields(tx, plugin.name, plugin.manifest?.fields);
    await grantDefaultPermissions(tx, plugin.name, plugin.manifest?.permissionSets);
  });

  await setStatus(tx, named('resumed'), { status: 'active', statusReason: null });
  await setStatus(tx, named('removed'), { status: 'disabled', statusReason: NOT_IN_PLAN });

  return changes.map((item) => ({ plugin: item.plugin.name, change: item.change }));
};
