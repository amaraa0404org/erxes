import {
  type Caller,
  db,
  type Db,
  pluginInstallations,
  plugins,
  withOrg,
  entitlements,
} from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';
import { fail } from '~/http/errors';
import { verifyJwt } from '~/lib/signing';
import { manifestOf } from '~/modules/plugins/installedVersion';
import { heardStanding, standingNow } from '~/modules/plans/standing';
import { accessHere } from '~/modules/plugins/pluginAccess';
import { requestedScopes } from '~/modules/plugins/requestedScopes';
import { PLUGIN_TOKEN, PluginClaims } from './pluginToken';

/**
 * Scopes the owner granted after the token was issued that the plugin still asks for. Read
 * only when the installation grants more than the token carries, so most requests skip it.
 */
const grantedSince = async (tx: Db, plugin: string, granted: string[], carried: Set<string>) => {
  const newer = granted.filter((scope) => !carried.has(scope));

  if (newer.length === 0) return [];

  const requested = new Set(requestedScopes({ manifest: await manifestOf(tx, plugin) }));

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
  const claims = await verifyJwt(token, PluginClaims, PLUGIN_TOKEN).catch(() => null);

  if (!claims) throw fail('UNAUTHORIZED', 'Sign in to continue');

  const [plugin] = await db()
    .select({ status: plugins.status, publisher: plugins.publisher })
    .from(plugins)
    .where(eq(plugins.name, claims.sub))
    .limit(1);

  if (plugin?.status !== 'active') throw fail('UNAUTHORIZED', 'Sign in to continue');

  const { org } = claims;

  if (!org) {
    // Its publisher's extension writes its manifest, so it gets no token of its own.
    if (plugin.publisher) throw fail('UNAUTHORIZED', 'Sign in to continue');

    req.log.setBindings({ actorId: claims.sub });

    return { caller: { type: 'plugin', plugin: claims.sub, scopes: [] }, orgId: null };
  }

  const { scopes, access } = await withOrg(org, async (tx) => {
    const [installation] = await tx
      .select({
        status: pluginInstallations.status,
        grantedScopes: pluginInstallations.grantedScopes,
        access: accessHere(tx),
        standing: standingNow(eq(entitlements.orgId, pluginInstallations.orgId)),
      })
      .from(pluginInstallations)
      .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
      .where(eq(pluginInstallations.plugin, claims.sub))
      .limit(1);

    if (installation?.status !== 'active') throw fail('UNAUTHORIZED', 'Sign in to continue');

    heardStanding(org, installation.standing);

    const granted = new Set(installation.grantedScopes);
    const carried = (claims.scope ?? '').split(' ').filter((scope) => granted.has(scope));

    return {
      access: installation.access,
      scopes: [
        ...carried,
        ...(await grantedSince(tx, claims.sub, installation.grantedScopes, new Set(carried))),
      ],
    };
  });

  req.log.setBindings({ orgId: org, actorId: claims.sub });

  return {
    caller: {
      type: 'plugin',
      plugin: claims.sub,
      scopes,
      ...(plugin.publisher && { access }),
    },
    orgId: org,
  };
};
