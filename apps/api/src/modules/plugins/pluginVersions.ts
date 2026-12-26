import type { PluginManifest } from '@erxes/core-contract';
import { type Db, pluginAudience, pluginInstallations, pluginVersions } from '@erxes/core-db';
import { and, eq, notInArray, sql } from 'drizzle-orm';
import { inOrder } from '~/lib/sequence';
import { NOT_IN_PLAN } from '~/modules/plans/access';
import { installJobs, queueInstallJobs, schedulePluginJobs } from './pluginJobs';
import { scopesIn, sitesIn } from './requestedScopes';

/** The versions of a plugin an extension keeps, and which one each organisation runs. */

const storeVersion = (tx: Db, plugin: string, manifest: PluginManifest, isReleased: boolean) => {
  const releasedAt = isReleased ? sql`now()` : null;

  return tx
    .insert(pluginVersions)
    .values({ plugin, version: manifest.version, manifest, releasedAt })
    .onConflictDoUpdate({
      target: [pluginVersions.plugin, pluginVersions.version],
      set: {
        manifest,
        ...(isReleased && { releasedAt: sql`coalesce(${pluginVersions.releasedAt}, now())` }),
      },
    });
};

const target = { scopes: scopesIn(sql`next.manifest`), sites: sitesIn(sql`next.manifest`) };

type Move = {
  org_id: string;
  before: string | null;
  after: string;
  updated_at: string;
};

/**
 * Gives each organisation that runs the plugin its version. A listed one runs its own at once:
 * what that asks for beyond the owner's yes is kept from it until they say so. Any other runs the
 * released one; when that asks for more than its owner said yes to, it stays on the released
 * version it has. One that was never released stays nowhere but where the plugin is listed.
 */
const moveVersions = async (tx: Db, plugin: string) => {
  const { rows } = await tx.execute<Move>(sql`
    update core_plugin_installations as i
    set version = wanted.version, updated_at = now()
    from (
      select i.org_id, i.version as before, next.version
      from core_plugin_installations i
      join core_plugins p on p.name = i.plugin
      left join core_plugin_audience here on here.org_id = i.org_id and here.plugin = i.plugin
      join core_plugin_versions next on next.plugin = i.plugin
        and next.version = case when here.plugin is null then p.manifest ->> 'version'
          else coalesce(here.version, p.latest, p.manifest ->> 'version') end
      left join core_plugin_versions now on now.plugin = i.plugin and now.version = i.version
      where i.plugin = ${plugin} and i.status = 'active'
        and i.version is distinct from next.version
        and (here.plugin is not null or now.released_at is null
          or (${target.scopes} <@ i.granted_scopes and ${target.sites} <@ i.granted_sites))
    ) as wanted
    where i.plugin = ${plugin} and i.org_id = wanted.org_id
    returning i.org_id, wanted.before, i.version as after, i.updated_at
  `);

  return rows;
};

/** A job a version is the first to run on install runs once where that version arrives. */
const queueNewJobs = async (
  tx: Db,
  plugin: string,
  moved: Awaited<ReturnType<typeof moveVersions>>,
) => {
  if (!moved.length) return;

  const versions = await tx.select().from(pluginVersions).where(eq(pluginVersions.plugin, plugin));
  const jobsOf = new Map(versions.map((row) => [row.version, installJobs(row.manifest)]));
  const steps = Map.groupBy(moved, ({ before, after }) => JSON.stringify([before, after]));

  await inOrder([...steps.values()], async (rows) => {
    const [step] = rows;
    const had = new Set(jobsOf.get(step?.before ?? '')?.map((job) => job.name));
    const added = jobsOf.get(step?.after ?? '')?.filter((job) => !had.has(job.name)) ?? [];

    if (!step?.before || !added.length) return;

    await queueInstallJobs(
      tx,
      plugin,
      added,
      rows.map((row) => ({ orgId: row.org_id, updatedAt: new Date(row.updated_at) })),
    );
  });
};

/**
 * Drops the versions nobody is listed for or runs any more, or ran until its access ended, but
 * `kept`, and schedules the jobs of the rest.
 */
const tidyVersions = async (tx: Db, plugin: string, kept: string[]) => {
  await tx.delete(pluginVersions).where(
    and(
      eq(pluginVersions.plugin, plugin),
      notInArray(pluginVersions.version, kept),
      sql`not exists (select 1 from ${pluginInstallations} where ${pluginInstallations.plugin} = ${plugin}
          and (${pluginInstallations.status} = 'active' or ${pluginInstallations.statusReason} = ${NOT_IN_PLAN})
          and ${pluginInstallations.version} = ${pluginVersions.version})`,
      sql`not exists (select 1 from ${pluginAudience} where ${pluginAudience.plugin} = ${plugin}
          and ${pluginAudience.version} = ${pluginVersions.version})`,
    ),
  );

  const left = await tx
    .select({ version: pluginVersions.version, manifest: pluginVersions.manifest })
    .from(pluginVersions)
    .where(eq(pluginVersions.plugin, plugin));

  const order = (version: string) => (kept.includes(version) ? kept.indexOf(version) : kept.length);

  await schedulePluginJobs(
    tx,
    plugin,
    left
      .toSorted((one, other) => order(one.version) - order(other.version))
      .flatMap(({ manifest }) => manifest.jobs ?? []),
  );
};

/** Moves organisations to the version they should run now, once `core_plugins` and its list say it. */
export const settleVersions = async (tx: Db, plugin: string, kept: string[]) => {
  await queueNewJobs(tx, plugin, await moveVersions(tx, plugin));
  await tidyVersions(tx, plugin, kept);
};

/** Keeps the newest version, those only some workspaces run and, when there is one, the released one. */
export const storeVersions = async (
  tx: Db,
  plugin: string,
  { listed, released }: { listed: PluginManifest[]; released: PluginManifest | null },
) => {
  await inOrder(listed, (manifest) => storeVersion(tx, plugin, manifest, false));

  if (released) await storeVersion(tx, plugin, released, true);
};
