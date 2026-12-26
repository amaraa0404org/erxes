import { organizations, plugins } from '@erxes/core-db';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { extensionTools } from '~/extensions/tools';
import { sha256 } from '~/lib/crypto';
import { adminDb, useTestDatabase } from './db';
import { useWorkspaces } from './workspaces.fixture';

const NAMES = ['fact_one', 'fact_two'];

describe('where plugins are installed, as extensions see it', () => {
  useTestDatabase();
  const t = useWorkspaces();
  const { installations } = extensionTools;

  beforeAll(async () => {
    await adminDb()
      .insert(plugins)
      .values(NAMES.map((name) => ({ name, secretHash: sha256(name) })));
  });

  afterAll(async () => {
    await adminDb().delete(plugins).where(inArray(plugins.name, NAMES));
  });

  const counted = async () =>
    (await installations.counts()).filter(({ plugin }) => NAMES.includes(plugin));

  it('counts workspaces, and tells when one installed and removed a plugin', async () => {
    const { api: pat } = await t.patAtAcme();
    const { api: boss } = t.server.browser();

    await boss.auth.signIn({
      email: 'boss@globex.mn',
      password: 'Boss-pass-1',
      subdomain: 'globex',
    });

    expect(await counted()).toEqual([]);
    expect(await installations.find(t.ids.acme, 'fact_one')).toBeNull();

    await pat.plugins.install({ name: 'fact_one' });
    await boss.plugins.install({ name: 'fact_one' });

    expect(await counted()).toEqual([{ plugin: 'fact_one', installs: 2, active: 2 }]);

    const running = await installations.find(t.ids.acme, 'fact_one');

    expect(running?.removedAt).toBeNull();
    expect(Date.parse(running?.installedAt ?? '')).toBeLessThanOrEqual(Date.now());

    await pat.plugins.uninstall({ name: 'fact_one' });

    const removed = await installations.find(t.ids.acme, 'fact_one');

    expect(removed?.installedAt).toBe(running?.installedAt);
    expect(Date.parse(removed?.removedAt ?? '')).toBeGreaterThan(
      Date.parse(running?.installedAt ?? ''),
    );
    expect(await counted()).toEqual([{ plugin: 'fact_one', installs: 2, active: 1 }]);

    const deleted = (deletedAt: Date | null) =>
      adminDb().update(organizations).set({ deletedAt }).where(eq(organizations.id, t.ids.globex));

    await deleted(new Date());
    expect(await counted()).toEqual([{ plugin: 'fact_one', installs: 1, active: 0 }]);
    await deleted(null);
  });
});
