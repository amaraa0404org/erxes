import { PluginManifest, type PluginScope } from '@erxes/core-contract';
import {
  accounts,
  type Db,
  organizations,
  PLUGIN_AUDIENCES,
  pluginAudience,
  pluginInstallations,
  plugins,
  runAs,
  system,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { ManagedPlugin, ManagedPlugins, PluginReader } from '@erxes/extension';
import { and, count, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { oneRow } from '~/lib/rows';
import { inOrder } from '~/lib/sequence';
import { turnOff } from './installations.service';
import { checkManifest } from './manifestChecks';
import { deletePlugin, reservedName } from './plugins.service';
import { settleVersions, storeVersions } from './pluginVersions';

/** Why it is off in a workspace whose listing ended. */
const NOT_LISTED = 'No longer shared with this workspace';

/**
 * What such a plugin may ask for: what a workspace can grant about its own records. The rest let a
 * plugin act as core or as people, spend the workspace's money or reach what other plugins keep.
 */
const SCOPES = new Set<PluginScope>([
  'activities:write',
  'customers:read',
  'customers:write',
  'events:read',
  'events:write',
  'exchange_rates:read',
  'live:write',
  'notifications:write',
  'payments:read',
  'products:read',
  'products:write',
  'units:read',
  'users:read',
]);

/** Where its code runs: over https, but on this computer while developing. */
const CodeUrl = z
  .url({ protocol: /^https?$/ })
  .max(500)
  .refine(
    (url) =>
      url.startsWith('https:') || (!config.isProduction && new URL(url).hostname === 'localhost'),
    { error: 'an https address' },
  );

/** Only these parts: a part core gets later stays closed to such plugins until it is added here. */
const ManagedManifest = z
  .strictObject(
    PluginManifest.pick({
      title: true,
      translations: true,
      description: true,
      version: true,
      frame: true,
      network: true,
      subscriptions: true,
      jobs: true,
      publicPaths: true,
    }).shape,
  )
  .extend({
    api: z.strictObject({ url: CodeUrl }),
    scopes: PluginManifest.shape.scopes.refine(
      (scopes) => scopes.every((scope) => SCOPES.has(scope)),
      {
        error: 'a scope such a plugin may not have',
      },
    ),
  });

/**
 * Names erxes' web app uses for its own pages (`/welcome`) and words (`personal`), which a plugin's
 * name is too: its address, and where its translations are kept.
 */
const WEB_NAMES = new Set(
  `ai_team assistant auth broadcasts channels common connect contact core data home marketplace
  notifications o objects onboarding organization personal product reports server settings
  translation ui views welcome workspace`.split(/\s+/),
);

const Readers = z.array(z.object({ orgId: z.string(), accountId: z.string() })).max(1000);

const Put = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  publisher: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  secretHash: z.string().regex(/^[0-9a-f]{64}$/),
  manifest: ManagedManifest,
  audience: Readers,
  trials: z
    .array(z.object({ manifest: ManagedManifest, audience: Readers }))
    .max(20)
    .default([]),
  released: z
    .object({ manifest: ManagedManifest, audience: z.enum(PLUGIN_AUDIENCES) })
    .nullish()
    .transform((released) => released ?? null),
  disabled: z.boolean(),
});

const taken = (name: string) => fail('TAKEN', `The name ${name} is taken`, { field: 'name' });

const readPut = (plugin: ManagedPlugin) => {
  const parsed = Put.safeParse(plugin);

  if (!parsed.success) {
    throw fail('INVALID_INPUT', z.prettifyError(parsed.error), {
      issues: parsed.error.issues.map(({ path, message }) => ({
        path: path.filter((part) => typeof part !== 'symbol'),
        message,
      })),
    });
  }

  return parsed.data;
};

const theirs = (publisher: string, name: string) =>
  and(eq(plugins.name, name), eq(plugins.publisher, publisher));

/** The row to write, locked: made when the name is free, refused when it is anyone else's. */
const claimRow = async (tx: Db, { name, publisher }: { name: string; publisher: string }) => {
  if (reservedName(name) || WEB_NAMES.has(name) || [...config.pluginKeys.values()].includes(name)) {
    throw taken(name);
  }

  await tx.insert(plugins).values({ name, publisher, audience: 'listed' }).onConflictDoNothing();

  const row = oneRow(await tx.select().from(plugins).where(eq(plugins.name, name)).for('update'));

  if (row.publisher !== publisher) throw taken(name);

  return row;
};

/** Ends the plugin's listing in these workspaces, and turns it off there. */
const leave = (row: typeof plugins.$inferSelect, orgIds: string[]) =>
  inOrder(orgIds, (orgId) =>
    withOrg(orgId, async (scoped) => {
      await scoped.delete(pluginAudience).where(eq(pluginAudience.plugin, row.name));

      // Released, it stays: `settleVersions` gives it the released version.
      if (row.latest) return;

      const [running] = await scoped
        .select({ plugin: pluginInstallations.plugin })
        .from(pluginInstallations)
        .where(
          and(eq(pluginInstallations.plugin, row.name), eq(pluginInstallations.status, 'active')),
        )
        .limit(1);

      if (running) {
        await runAs(system('plugin listing'), () => turnOff(scoped, row, NOT_LISTED));
      }
    }),
  );

/** Lists the plugin for exactly these people, in workspaces that still exist. */
const setAudience = async (
  tx: Db,
  row: typeof plugins.$inferSelect,
  wanted: (PluginReader & { version: string | null })[],
) => {
  const [orgs, people, listed] = await Promise.all([
    tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(
        inArray(
          organizations.id,
          wanted.map((reader) => reader.orgId),
        ),
      ),
    tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(
        inArray(
          accounts.id,
          wanted.map((reader) => reader.accountId),
        ),
      ),
    tx.select().from(pluginAudience).where(eq(pluginAudience.plugin, row.name)),
  ]);

  const orgIds = new Set(orgs.map((org) => org.id));
  const accountIds = new Set(people.map((person) => person.id));

  const readers = new Map(
    wanted
      .filter(({ orgId, accountId }) => orgIds.has(orgId) && accountIds.has(accountId))
      .map((reader) => [reader.orgId, reader]),
  );

  // Unless it is released, also where it was installed and the listing went another way.
  const installed = row.latest
    ? []
    : await tx
        .select({ orgId: pluginInstallations.orgId })
        .from(pluginInstallations)
        .where(eq(pluginInstallations.plugin, row.name));

  const before = new Set([...listed, ...installed].map((entry) => entry.orgId));

  await leave(
    row,
    [...before].filter((orgId) => !readers.has(orgId)),
  );

  if (!readers.size) return;

  // Whoever is listed now, not who was: a workspace may have changed hands.
  await tx.delete(pluginAudience).where(eq(pluginAudience.plugin, row.name));
  await tx
    .insert(pluginAudience)
    .values([...readers.values()].map((reader) => ({ ...reader, plugin: row.name })));
};

/** The versions to keep even while nobody runs them: the released one, then the newest. */
const keptVersions = ({
  manifest,
  latest,
}: Pick<typeof plugins.$inferSelect, 'manifest' | 'latest'>) =>
  [manifest?.version, latest].filter((version) => version != null);

const put = async (plugin: ManagedPlugin) => {
  const { name, publisher, secretHash, manifest, audience, trials, released, disabled } =
    readPut(plugin);

  const listed = [manifest, ...trials.map((trial) => trial.manifest)];

  for (const one of [...listed, ...(released ? [released.manifest] : [])]) checkManifest(name, one);

  /** `manifest` is everybody's, and what a server of an earlier release would run. */
  const versions = {
    manifest: released?.manifest ?? manifest,
    latest: released && manifest.version,
  };

  await withSystem('managed plugin', async (tx) => {
    const row = await claimRow(tx, { name, publisher });

    await tx
      .update(plugins)
      .set({
        // Its keeper hands every copy the new secret, so the old one ends at once.
        secretHash,
        previousSecretHash: null,
        previousSecretExpiresAt: null,
        audience: released?.audience ?? 'listed',
        status: disabled ? 'disabled' : 'active',
        ...versions,
        updatedAt: sql`now()`,
      })
      .where(eq(plugins.name, name));

    // First, so a workspace that leaves gets none of the new version's jobs.
    await setAudience(tx, { ...row, ...versions }, [
      ...audience.map((reader) => ({ ...reader, version: null })),
      ...trials.flatMap((trial) =>
        trial.audience.map((reader) => ({ ...reader, version: trial.manifest.version })),
      ),
    ]);
    await storeVersions(tx, name, { listed, released: released?.manifest ?? null });
    await settleVersions(tx, name, keptVersions(versions));
  });
};

/** Plugins an extension keeps for the people it lists (`tools.plugins`). */
export const managedPlugins: ManagedPlugins = {
  put,
  remove: (publisher, name) =>
    withSystem('managed plugin', async (tx) => {
      const [row] = await tx
        .select({ name: plugins.name })
        .from(plugins)
        .where(theirs(publisher, name))
        .for('update');

      if (row) await deletePlugin(tx, name);

      return Boolean(row);
    }),
  audience: (publisher, name) =>
    withSystem('managed plugin', (tx) =>
      tx
        .select({ orgId: pluginAudience.orgId, accountId: pluginAudience.accountId })
        .from(pluginAudience)
        .innerJoin(plugins, eq(plugins.name, pluginAudience.plugin))
        .where(theirs(publisher, name)),
    ),
  withdraw: (publisher, name, orgIds) =>
    withSystem('managed plugin', async (tx) => {
      const [row] = await tx.select().from(plugins).where(theirs(publisher, name)).for('update');

      if (!row) return;

      await leave(row, orgIds);
      await settleVersions(tx, name, keptVersions(row));
    }),
  installedIn: (publisher, name) =>
    withSystem('managed plugin', async (tx) => {
      const rows = await tx
        .select({ orgId: pluginInstallations.orgId })
        .from(pluginInstallations)
        .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
        .where(and(theirs(publisher, name), eq(pluginInstallations.status, 'active')));

      return rows.map((entry) => entry.orgId);
    }),
  versionsIn: (publisher, name) =>
    withSystem('managed plugin', async (tx) => {
      const rows = await tx
        .select({ version: pluginInstallations.version, workspaces: count() })
        .from(pluginInstallations)
        .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
        .where(and(theirs(publisher, name), eq(pluginInstallations.status, 'active')))
        .groupBy(pluginInstallations.version);

      return rows.flatMap(({ version, workspaces }) => (version ? [{ version, workspaces }] : []));
    }),
};
