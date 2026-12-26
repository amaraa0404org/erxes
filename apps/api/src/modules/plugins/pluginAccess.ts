import type { PluginAccess } from '@erxes/core-contract';
import { type Db, pluginAccess, pluginAudience, plugins } from '@erxes/core-db';
import { and, eq, exists, inArray, notExists, sql } from 'drizzle-orm';

const listing = (client: Db) =>
  client
    .select({ one: sql`1` })
    .from(pluginAudience)
    .where(eq(pluginAudience.plugin, plugins.name));

/**
 * What a plugin an extension keeps may do in the scope's organisation, where `plugins` is read:
 * everything unless it needs access, and then what its extension said last. An organisation it is
 * listed for needs none. `full` for the server's own, which plans decide about.
 */
export const accessHere = (client: Db) =>
  sql<PluginAccess>`case when not ${plugins.needsAccess} or ${exists(listing(client))} then 'full'
    else coalesce((${client
      .select({ access: pluginAccess.access })
      .from(pluginAccess)
      .where(eq(pluginAccess.plugin, plugins.name))}), 'off') end`;

/** Where one that needs access has it from its extension, not because it is listed or had it before. */
export const paysHere = (client: Db) =>
  sql<boolean>`(${and(
    eq(plugins.needsAccess, true),
    notExists(listing(client)),
    exists(
      client
        .select({ one: sql`1` })
        .from(pluginAccess)
        .where(
          and(
            eq(pluginAccess.plugin, plugins.name),
            eq(pluginAccess.kept, false),
            inArray(pluginAccess.access, ['full', 'warning']),
          ),
        ),
    ),
  )})`;
