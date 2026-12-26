import { migrationsFolder, pluginInstallations, plugins, pluginVersions } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { install, MANIFEST, useManagedPlugin } from './managedPlugin.fixture';

/** The part of migration 0231 that writes down what runs already. */
const backfill = async () => {
  const text = await readFile(join(migrationsFolder(), '0231_plugin_versions.sql'), 'utf8');

  return sql.raw(
    text.split('--> statement-breakpoint').find((part) => part.includes('DO $versions$')) ?? '',
  );
};

describe('writing down the versions that run', () => {
  useTestDatabase();

  const { t, developer, put, installation } = useManagedPlugin();

  it('keeps each workspace on what it has, with the sites it could call, under forced row level security', async () => {
    const { acme, accountId } = await developer();

    await put(accountId);
    await install(acme);
    // As the release before left them.
    await adminDb().delete(pluginVersions);
    await adminDb()
      .update(pluginInstallations)
      .set({ version: null, grantedSites: sql`'{}'` });

    const migration = await backfill();

    await adminDb().transaction(async (tx) => {
      await tx.execute(
        sql`grant all on core_plugin_versions, core_plugins to ${sql.identifier(TEST_RUNTIME_ROLE)}`,
      );
      await tx.execute(sql`set local role ${sql.identifier(TEST_RUNTIME_ROLE)}`);
      await tx.execute(migration);
    });

    expect(await installation()).toMatchObject({ version: '1', grantedSites: MANIFEST.network });
    expect(await adminDb().select().from(pluginVersions)).toMatchObject([
      { plugin: 'visits', version: '1', releasedAt: null },
    ]);

    // The server's own stay as they are.
    const own = await adminDb()
      .select({ version: pluginInstallations.version })
      .from(pluginInstallations)
      .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
      .where(sql`${plugins.publisher} is null`);

    expect(own.every(({ version }) => version === null)).toBe(true);
    expect(
      await adminDb()
        .select()
        .from(pluginInstallations)
        .where(eq(pluginInstallations.orgId, t.ids.acme)),
    ).not.toEqual([]);
  });
});
