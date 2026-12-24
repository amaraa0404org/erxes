import { type Caller, db, pluginInstallations, plugins, withOrg } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { verifyJwt } from '~/lib/signing';
import { requestedScopes } from '~/modules/plugins/requestedScopes';

/** JOSE `typ` of plugin access tokens (`POST /plugins/token`). */
export const PLUGIN_ACCESS_TYP = 'erxes-plugin-access+jwt';

const PluginClaims = z.object({
  sub: z.string(),
  org: z.string().optional(),
  scope: z.string().optional(),
});

/**
 * Scopes the owner granted after the token was issued that the plugin still asks for. Read
 * only when the installation grants more than the token carries, so most requests skip it.
 */
const grantedSince = async (plugin: string, granted: string[], carried: Set<string>) => {
  const newer = granted.filter((scope) => !carried.has(scope));

  if (newer.length === 0) return [];

  const [row] = await db()
    .select({ manifest: plugins.manifest })
    .from(plugins)
    .where(eq(plugins.name, plugin))
    .limit(1);

  const requested = new Set(row ? requestedScopes(row) : []);

  return newer.filter((scope) => requested.has(scope));
};

/**
 * A plugin token (`POST /plugins/token`), checked on every request against
 * the registry and the organisation's installation: disabling a plugin or
 * uninstalling it cuts it off at once, and a scope the owner approved after
 * the token was issued works at once. A token without an organisation is the
 * plugin's own (its manifest only).
 */
export const resolvePlugin = async (
  req: Request,
  token: string,
): Promise<{ caller: Caller; orgId: string | null }> => {
  const claims = await verifyJwt(token, PluginClaims, {
    typ: PLUGIN_ACCESS_TYP,
    audience: 'erxes-core',
  }).catch(() => null);

  if (!claims) throw fail('UNAUTHORIZED', 'Sign in to continue');

  const [plugin] = await db()
    .select({ status: plugins.status })
    .from(plugins)
    .where(eq(plugins.name, claims.sub))
    .limit(1);

  if (plugin?.status !== 'active') throw fail('UNAUTHORIZED', 'Sign in to continue');

  const { org } = claims;

  if (!org) {
    req.log.setBindings({ actorId: claims.sub });

    return { caller: { type: 'plugin', plugin: claims.sub, scopes: [] }, orgId: null };
  }

  const [installation] = await withOrg(org, (tx) =>
    tx
      .select({
        status: pluginInstallations.status,
        grantedScopes: pluginInstallations.grantedScopes,
      })
      .from(pluginInstallations)
      .where(eq(pluginInstallations.plugin, claims.sub))
      .limit(1),
  );

  if (installation?.status !== 'active') throw fail('UNAUTHORIZED', 'Sign in to continue');

  const granted = new Set(installation.grantedScopes);
  const carried = (claims.scope ?? '').split(' ').filter((scope) => granted.has(scope));
  const since = await grantedSince(claims.sub, installation.grantedScopes, new Set(carried));

  req.log.setBindings({ orgId: org, actorId: claims.sub });

  return {
    caller: {
      type: 'plugin',
      plugin: claims.sub,
      scopes: [...carried, ...since],
    },
    orgId: org,
  };
};
