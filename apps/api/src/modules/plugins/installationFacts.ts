import {
  organizations,
  pluginAudience,
  pluginInstallations,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { Installations } from '@erxes/extension';
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';

/** Where plugins are installed, for extensions. */
export const installationFacts: Installations = {
  counts: () =>
    withSystem('count plugin installations', (tx) =>
      tx
        .select({
          plugin: pluginInstallations.plugin,
          installs: count(),
          active:
            sql<number>`count(*) filter (where ${pluginInstallations.status} = 'active')`.mapWith(
              Number,
            ),
        })
        .from(pluginInstallations)
        .innerJoin(organizations, eq(organizations.id, pluginInstallations.orgId))
        .leftJoin(
          pluginAudience,
          and(
            eq(pluginAudience.orgId, pluginInstallations.orgId),
            eq(pluginAudience.plugin, pluginInstallations.plugin),
          ),
        )
        .where(and(isNull(organizations.deletedAt), isNull(pluginAudience.plugin)))
        .groupBy(pluginInstallations.plugin)
        .orderBy(asc(pluginInstallations.plugin)),
    ),
  find: (orgId, plugin) =>
    withOrg(orgId, async (tx) => {
      const [row] = await tx
        .select({
          status: pluginInstallations.status,
          installedAt: pluginInstallations.installedAt,
          updatedAt: pluginInstallations.updatedAt,
        })
        .from(pluginInstallations)
        .where(eq(pluginInstallations.plugin, plugin))
        .limit(1);

      if (!row) return null;

      return {
        installedAt: row.installedAt.toISOString(),
        removedAt: row.status === 'active' ? null : row.updatedAt.toISOString(),
      };
    }),
};
