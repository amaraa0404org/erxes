import type { PluginAccess } from '@erxes/core-contract';
import { type Db, pluginAccess, pluginAudience, plugins } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';

/**
 * What a plugin an extension keeps may do in the scope's organisation, where `plugins` is read:
 * everything unless it needs access, and then what its extension said last. An organisation it is
 * listed for needs none. `full` for the server's own, which plans decide about.
 */
export const accessHere = (client: Db) =>
  sql<PluginAccess>`case when not ${plugins.needsAccess} or exists (${client
    .select({ one: sql`1` })
    .from(pluginAudience)
    .where(eq(pluginAudience.plugin, plugins.name))}) then 'full'
    else coalesce((${client
      .select({ access: pluginAccess.access })
      .from(pluginAccess)
      .where(eq(pluginAccess.plugin, plugins.name))}), 'off') end`;
