import type { PluginAccess } from '@erxes/core-contract';
import {
  type Db,
  pluginAudience,
  pluginInstallations,
  plugins,
  pluginVersions,
  type StoredPluginManifest,
} from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

/**
 * Left-joins `pluginVersions` to an installation, for `installedManifest`. A plugin an extension
 * keeps may run in another version here than elsewhere; the server's own have one for everybody.
 */
export const itsVersion = and(
  eq(pluginVersions.plugin, pluginInstallations.plugin),
  eq(pluginVersions.version, pluginInstallations.version),
);

/** The manifest of the version an installation runs, where `itsVersion` is joined. */
export const installedManifest = sql<StoredPluginManifest | null>`coalesce(${pluginVersions.manifest}, ${plugins.manifest})`;

/** The version a listed organisation runs: left-join it with `isNewestHere`. */
export const newestVersion = alias(pluginVersions, 'newest');

/** Where the scope's organisation is listed for the plugin: the version kept for it, else the newest. */
export const isNewestHere = (client: Db) =>
  and(
    eq(newestVersion.plugin, plugins.name),
    eq(
      newestVersion.version,
      client
        .select({ version: sql`coalesce(${pluginAudience.version}, ${plugins.latest})` })
        .from(pluginAudience)
        .where(eq(pluginAudience.plugin, plugins.name)),
    ),
  );

/** The manifest this organisation gets when it installs or approves, where `isNewestHere` joined it. */
export const offeredManifest = sql<StoredPluginManifest | null>`coalesce(${newestVersion.manifest}, ${plugins.manifest})`;

/** What core's tokens tell the server of a plugin an extension keeps. */
export interface PluginRun {
  /** The version to run for this organisation, and no other. */
  version: string;
  /** The sites it may call from here: those this version names and the owner said yes to. */
  sites: string[];
  /** What it may do here, for one that needs access; a session's `access` is its member's or key's. */
  standing?: PluginAccess;
}

/** Null for the server's own plugins, which run where they are deployed. */
export const pluginRun = (row: {
  publisher: string | null;
  needsAccess: boolean;
  access: PluginAccess;
  grantedSites: string[];
  manifest: Pick<StoredPluginManifest, 'version' | 'network'> | null;
}): PluginRun | null =>
  row.publisher && row.manifest
    ? {
        version: row.manifest.version,
        sites: (row.manifest.network ?? []).filter((site) => row.grantedSites.includes(site)),
        ...(row.needsAccess && { standing: row.access }),
      }
    : null;

/** The manifest that `plugin` runs with in this organisation, on or off. */
export const manifestOf = async (client: Db, plugin: string) => {
  const [row] = await client
    .select({ manifest: installedManifest })
    .from(pluginInstallations)
    .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
    .leftJoin(pluginVersions, itsVersion)
    .where(eq(pluginInstallations.plugin, plugin))
    .limit(1);

  return row?.manifest ?? null;
};
