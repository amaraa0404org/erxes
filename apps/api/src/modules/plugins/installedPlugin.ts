import { type Db, pluginInstallations, plugins, pluginVersions } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import { installedManifest, itsVersion } from './installedVersion';

/**
 * The plugin `name` when it is active and this organisation has it installed and running, with
 * the manifest of the version it runs here.
 */
export const installedPlugin = async (client: Db, name: string) => {
  const [row] = await client
    .select({
      plugin: plugins,
      manifest: installedManifest,
      grantedSites: pluginInstallations.grantedSites,
    })
    .from(plugins)
    .innerJoin(pluginInstallations, eq(pluginInstallations.plugin, plugins.name))
    .leftJoin(pluginVersions, itsVersion)
    .where(
      and(
        eq(plugins.name, name),
        eq(plugins.status, 'active'),
        eq(pluginInstallations.status, 'active'),
      ),
    )
    .limit(1);

  return row && { ...row.plugin, manifest: row.manifest, grantedSites: row.grantedSites };
};

/** Every plugin that is active and that this organisation has installed and running. */
export const installedPlugins = (client: Db) =>
  client
    .select({ name: plugins.name, manifest: installedManifest })
    .from(plugins)
    .innerJoin(pluginInstallations, eq(pluginInstallations.plugin, plugins.name))
    .leftJoin(pluginVersions, itsVersion)
    .where(and(eq(pluginInstallations.status, 'active'), eq(plugins.status, 'active')));
