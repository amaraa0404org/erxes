import { CORE_PERMISSION_AREAS, type PluginManifest } from '@erxes/core-contract';
import {
  caller,
  type Db,
  db,
  organizations,
  pluginInstallations,
  plugins,
  type StoredPluginManifest,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { textArray } from '@erxes/plugin-sdk/filter';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { config } from '~/config';
import { planSource } from '~/extensions/extensions';
import { PLUGIN_TOKEN } from '~/http/pluginToken';
import { fail } from '~/http/errors';
import { randomToken, safeEqual, sha256 } from '~/lib/crypto';
import { inOrder } from '~/lib/sequence';
import { signJwt } from '~/lib/signing';
import { syncPluginDataFields } from '~/modules/dataExtensions/pluginFieldSync';
import { licenseWarnings } from '~/modules/license/license';
import { grantDefaultPermissions } from '~/modules/roles/defaultGrants';
import { manifestOf } from './installedVersion';
import { checkManifest } from './manifestChecks';
import { manifestWarnings } from './manifestWarnings';
import { accessHere, paysHere } from './pluginAccess';
import { installJobs, queueInstallJobs, schedulePluginJobs } from './pluginJobs';
import { requestedScopes } from './requestedScopes';

type PluginRow = typeof plugins.$inferSelect;

/** Plugin server tokens (client credentials). */
const PLUGIN_TOKEN_TTL_SECONDS = 15 * 60;

/** After rotation, the previous secret keeps working this long. */
const SECRET_OVERLAP_HOURS = 24;

/** The server's own plugins: an extension keeps the others, for the people it lists. */
const ownPlugins = isNull(plugins.publisher);

/**
 * With auto-install the deployment decides the plugins, and with plans the plan does, so a newer
 * version's scopes are granted where it is installed, as an owner approving them on
 * the Marketplace would. Returns the installations it granted them.
 */
const approveNewScopes = async (tx: Db, plugin: string, manifest: PluginManifest) => {
  if (!config.plugins.autoInstall && !planSource()) return [];

  const [own] = await tx
    .select({ name: plugins.name })
    .from(plugins)
    .where(and(eq(plugins.name, plugin), ownPlugins))
    .limit(1);

  if (!own) return [];

  const scopes = requestedScopes({ manifest });

  return tx
    .update(pluginInstallations)
    .set({ grantedScopes: scopes, updatedAt: sql`now()` })
    .where(
      and(
        eq(pluginInstallations.plugin, plugin),
        eq(pluginInstallations.status, 'active'),
        sql`not ${textArray(scopes)} <@ ${pluginInstallations.grantedScopes}`,
      ),
    )
    .returning({ orgId: pluginInstallations.orgId, updatedAt: pluginInstallations.updatedAt });
};

const queueVersionJobs = async (
  tx: Db,
  plugin: string,
  before: StoredPluginManifest | null | undefined,
  manifest: PluginManifest,
) => {
  const jobs = installJobs(manifest);
  const approved = await approveNewScopes(tx, plugin, manifest);

  await queueInstallJobs(tx, plugin, jobs, approved);

  const had = new Set(installJobs(before).map((job) => job.name));
  const added = jobs.filter((job) => !had.has(job.name));

  if (!added.length) return;

  const granted = new Set(approved.map((row) => row.orgId));

  const installed = await tx
    .select({ orgId: pluginInstallations.orgId, updatedAt: pluginInstallations.updatedAt })
    .from(pluginInstallations)
    .where(and(eq(pluginInstallations.plugin, plugin), eq(pluginInstallations.status, 'active')));

  await queueInstallJobs(
    tx,
    plugin,
    added,
    installed.filter((row) => !granted.has(row.orgId)),
    approved.length,
  );
};

/**
 * Installs every plugin row in every organisation, in one insert. Each installation it makes runs
 * the plugin's `onInstall` jobs, as an owner installing it does (a copy of core's branches).
 */
const installAll = async (
  tx: Db,
  orgIds: string[],
  rows: Pick<PluginRow, 'name' | 'manifest'>[],
) => {
  const values = orgIds.flatMap((orgId) =>
    rows.map((row) => ({ orgId, plugin: row.name, grantedScopes: requestedScopes(row) })),
  );

  if (!values.length) return;

  const made = await tx.insert(pluginInstallations).values(values).onConflictDoNothing().returning({
    orgId: pluginInstallations.orgId,
    plugin: pluginInstallations.plugin,
    updatedAt: pluginInstallations.updatedAt,
  });

  await inOrder(rows, (row) =>
    queueInstallJobs(
      tx,
      row.name,
      installJobs(row.manifest),
      made.filter(({ plugin }) => plugin === row.name),
    ),
  );
};

/** Takes the plugin off the server: its installations, listings and schedules go with it. */
export const deletePlugin = async (tx: Db, name: string) => {
  await schedulePluginJobs(tx, name, []);
  await tx.delete(plugins).where(eq(plugins.name, name));
};

/** The plugin's row, which nobody else changes until `tx` ends. */
const lockPlugin = async (tx: Db, name: string) => {
  const [found] = await tx
    .select()
    .from(plugins)
    .where(eq(plugins.name, name))
    .for('update')
    .limit(1);

  return found;
};

/** Registers a new plugin; with auto-install every organisation gets it. False when it is there. */
const registerPlugin = async (tx: Db, name: string, hash: string) => {
  const [row] = await tx
    .insert(plugins)
    .values({ name, secretHash: hash, secretRotatedAt: sql`now()` })
    .onConflictDoNothing({ target: plugins.name })
    .returning();

  if (!row) return false;

  if (config.plugins.autoInstall) {
    const orgs = await tx.select({ id: organizations.id }).from(organizations);

    await installAll(
      tx,
      orgs.map((org) => org.id),
      [row],
    );
  }

  return true;
};

/**
 * Makes `hash` the plugin's secret. A new plugin is registered (and, with
 * auto-install, installed in every organisation once: a system scope); a
 * changed secret keeps the old one working for 24 hours. Several copies of a
 * Worker may do so at once as they start: one registers it, the others find it.
 */
const storeSecret = (name: string, hash: string) =>
  withSystem('plugin registry', async (tx) => {
    const found = await lockPlugin(tx, name);

    // The server's own plugin takes its name back, with nothing of the other's left on it.
    if (found?.publisher) await deletePlugin(tx, name);

    const isNew = !found || found.publisher !== null;

    if (isNew && (await registerPlugin(tx, name, hash))) return;

    const existing = isNew ? await lockPlugin(tx, name) : found;

    if (!existing || existing.secretHash === hash) return;

    await tx
      .update(plugins)
      .set({
        secretHash: hash,
        previousSecretHash: existing.secretHash,
        previousSecretExpiresAt: sql`now() + make_interval(hours => ${SECRET_OVERLAP_HOURS})`,
        secretRotatedAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(eq(plugins.name, name));
  });

/** A plugin named after a core area would declare core's permissions as its own. */
export const reservedName = (name: string) => CORE_PERMISSION_AREAS.has(name);

/**
 * Brings the registry in line with `CORE_PLUGIN_KEYS` (`name:secret`) at startup: on Workers that is
 * each copy's first call, so it writes only what changed.
 */
export const syncPluginSecrets = async () => {
  const reserved = [...config.pluginKeys.values()].filter(reservedName);

  if (reserved.length) {
    throw new Error(
      `CORE_PLUGIN_KEYS: ${reserved.join(', ')} ${reserved.length > 1 ? 'are' : 'is'} reserved for core's own permissions; rename the plugin`,
    );
  }

  if (config.pluginKeys.size === 0) return;

  const keys = Array.from(config.pluginKeys, ([secret, name]) => ({ name, hash: sha256(secret) }));

  const stored = await withSystem('plugin registration', (tx) =>
    tx.select({ name: plugins.name, hash: plugins.secretHash }).from(plugins),
  );

  const hashes = new Map(stored.map(({ name, hash }) => [name, hash]));

  // One name may come with two secrets (a rotation): they are stored in order, and the later one wins.
  const newest = new Map(keys.map(({ name, hash }) => [name, hash]));

  const changed = new Set(
    [...newest].flatMap(([name, hash]) => (hashes.get(name) === hash ? [] : [name])),
  );

  await inOrder(
    keys.filter(({ name }) => changed.has(name)),
    ({ name, hash }) => storeSecret(name, hash),
  );
};

/** A new random client secret for a plugin; the previous one works 24 more hours. Prints nowhere: the caller shows it once. */
export const rotatePluginSecret = async (name: string) => {
  const secret = `erxp_${randomToken(32)}`;

  await storeSecret(name, sha256(secret));

  return secret;
};

/** New organisations get every active plugin when auto-install is on (self-hosted, development). */
export const installPluginsForNewOrganization = async (tx: Db, orgId: string) => {
  // Where there are plans, they decide (`reconcilePlugins`), not the deployment.
  if (!config.plugins.autoInstall || planSource()) return;

  const rows = await tx
    .select()
    .from(plugins)
    .where(and(eq(plugins.status, 'active'), ownPlugins));

  await installAll(tx, [orgId], rows);
  await withOrg(orgId, (scoped) =>
    inOrder(rows, async (row) => {
      await syncPluginDataFields(scoped, row.name, row.manifest?.fields);
      await grantDefaultPermissions(scoped, row.name, row.manifest?.permissionSets);
    }),
  );
};

const invalidClient = () => fail('INVALID_CLIENT', 'Unknown plugin or wrong client secret');

/**
 * The scopes the organisation granted that the plugin still asks for (it must be installed there), and
 * what one that needs access may do, and whether it is paid for.
 */
const grantedHere = async (row: PluginRow, org: string) => {
  const { installation, manifest, standing, pays } = await withOrg(org, async (tx) => {
    const [found] = await tx
      .update(pluginInstallations)
      .set({ lastTokenAt: sql`now()` })
      .where(eq(pluginInstallations.plugin, row.name))
      .returning();

    const [here] = await tx
      .select({ standing: accessHere(tx), pays: paysHere(tx) })
      .from(plugins)
      .where(and(eq(plugins.name, row.name), eq(plugins.needsAccess, true)));

    return { installation: found, manifest: await manifestOf(tx, row.name), ...here };
  });

  if (installation?.status !== 'active') {
    throw fail('NOT_INSTALLED', `${row.name} is not installed in this organisation`);
  }

  const requested = new Set(requestedScopes({ manifest }));

  return {
    scope: installation.grantedScopes.filter((scope) => requested.has(scope)).join(' '),
    standing,
    ...(pays && { pays }),
  };
};

/**
 * Client credentials → a short-lived ES256 token. With `org`, only for an
 * organisation that installed the plugin, carrying the scopes it granted
 * (and the plugin still asks for); without, a deployment-wide token for the
 * manifest.
 */
export const issuePluginToken = async (input: {
  client_id: string;
  client_secret: string;
  org?: string;
}) => {
  const [row] = await db().select().from(plugins).where(eq(plugins.name, input.client_id)).limit(1);
  const hash = sha256(input.client_secret);

  if (!row || row.status !== 'active') throw invalidClient();

  // Its publisher's extension writes its manifest, so it gets a token for a workspace only.
  if (row.publisher && !input.org) throw invalidClient();

  const current = row.secretHash !== null && safeEqual(row.secretHash, hash);

  const previous =
    !current &&
    row.previousSecretHash !== null &&
    safeEqual(row.previousSecretHash, hash) &&
    row.previousSecretExpiresAt !== null &&
    row.previousSecretExpiresAt.getTime() > Date.now();

  if (!current && !previous) throw invalidClient();

  const { scope, ...here } = input.org ? await grantedHere(row, input.org) : { scope: 'manifest' };

  await db()
    .update(plugins)
    .set({ lastSeenAt: sql`now()` })
    .where(eq(plugins.name, row.name));

  const access_token = await signJwt(
    { org: input.org, scope },
    {
      ...PLUGIN_TOKEN,
      subject: row.name,
      expiresInSeconds: PLUGIN_TOKEN_TTL_SECONDS,
    },
  );

  return {
    access_token,
    token_type: 'Bearer' as const,
    expires_in: PLUGIN_TOKEN_TTL_SECONDS,
    scope,
    ...here,
  };
};

/** Writes the plugin's new version, and brings what it has everywhere in line with it. */
const storeManifest = async (
  tx: Db,
  plugin: string,
  before: StoredPluginManifest | null | undefined,
  manifest: PluginManifest,
) => {
  await tx
    .update(plugins)
    .set({ manifest: manifest satisfies StoredPluginManifest, updatedAt: sql`now()` })
    .where(eq(plugins.name, plugin));
  await schedulePluginJobs(tx, plugin, manifest.jobs);
  await queueVersionJobs(tx, plugin, before, manifest);
  // Every organisation that has it gets the manifest's fields, and what its sets newly give.
  await syncPluginDataFields(tx, plugin, manifest.fields);
  await grantDefaultPermissions(tx, plugin, manifest.permissionSets, before?.permissionSets);
};

/** The plugin's own manifest (deployment-wide token). */
export const registerManifest = async (manifest: PluginManifest) => {
  const { plugin } = caller('plugin');

  // A row registered before the name was reserved still can't claim core's permissions.
  if (reservedName(plugin)) {
    throw fail('NAMESPACE_REQUIRED', `"${plugin}" is a core area: rename the plugin`);
  }

  if (manifest.frame) {
    throw fail('NOT_ALLOWED', 'Framed screens are for plugins an extension keeps: use ui');
  }

  checkManifest(plugin, manifest);

  await withSystem('plugin manifest', async (tx) => {
    const [before] = await tx
      .select({ manifest: plugins.manifest, publisher: plugins.publisher })
      .from(plugins)
      .where(eq(plugins.name, plugin))
      .for('update');

    if (before?.publisher) throw fail('NOT_ALLOWED', 'Its publisher writes this manifest');

    await storeManifest(tx, plugin, before?.manifest, manifest);
  });

  return {
    ok: true as const,
    warnings: [...manifestWarnings(manifest), ...(await licenseWarnings(plugin, manifest))],
  };
};
