import { plugins } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { extensionTools } from '~/extensions/tools';
import { sha256 } from '~/lib/crypto';
import { refreshAllEntitlements } from '~/modules/plans/entitlements';
import { syncPluginSecrets } from '~/modules/plugins/plugins.service';
import { adminDb, useTestDatabase } from './db';
import {
  SECRET,
  KEEPER,
  manifestWith,
  install,
  schedules,
  useManagedPlugin,
} from './managedPlugin.fixture';
import { planned } from './planSource';

describe('how an extension keeps a plugin', () => {
  useTestDatabase();

  const { t, kept, plans, developer, put, tokenFor, installation } = useManagedPlugin();
  const { people, store } = extensionTools;

  it('can not take a name that is somebody else’s', async () => {
    const { accountId } = await developer();
    const taken = { code: 'TAKEN' };

    await adminDb()
      .insert(plugins)
      .values({ name: 'sales', secretHash: sha256('theirs') });

    // `hr` is in CORE_PLUGIN_KEYS, `sales` registered itself, `contacts` and `welcome` are core's.
    await expect(put(accountId, { name: 'hr' })).rejects.toMatchObject(taken);
    await expect(put(accountId, { name: 'sales' })).rejects.toMatchObject(taken);
    await expect(put(accountId, { name: 'contacts' })).rejects.toMatchObject(taken);
    await expect(put(accountId, { name: 'welcome' })).rejects.toMatchObject(taken);
    await put(accountId);
    await expect(put(accountId, { publisher: 'another' })).rejects.toMatchObject(taken);
    expect(await kept.remove('another', 'visits')).toBe(false);
    expect(await kept.remove(KEEPER, 'sales')).toBe(false);

    const [sales] = await adminDb().select().from(plugins).where(eq(plugins.name, 'sales'));

    expect(sales).toMatchObject({ publisher: null, audience: 'all', secretHash: sha256('theirs') });
    await adminDb().delete(plugins).where(eq(plugins.name, 'sales'));
  });

  it.each([
    ['screens that run in erxes', { ui: { remote: 'x', entry: 'https://e.example.com/r.js' } }],
    ['signing people in', { signIn: { label: 'Mine' } }],
    ['apps of its own', { oauth: { redirectUris: ['https://e.example.com/'] } }],
    ['other plugins’ data', { pluginReads: [{ plugin: 'hr', permissions: ['hr.leave.view'] }] }],
    ['agents', { agents: [] }],
    ['fields', { fields: [] }],
    ['a place among core’s apps', { extends: 'core' }],
    ['documents', { api: { url: 'https://r.example.com', docs: [] } }],
    ['a plain address', { api: { url: 'http://r.example.com' } }],
    ['acting for members', { scopes: ['users:write'] }],
    ['money', { scopes: ['payments:write'] }],
    ['a scope nobody knows', { scopes: ['everything'] }],
    ['a part core does not know', { anything: true }],
  ])('refuses %s', async (_what, part) => {
    const { accountId } = await developer();

    await expect(put(accountId, manifestWith(part))).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(await kept.audience(KEEPER, 'visits')).toEqual([]);
  });

  it('can not write its own manifest', async () => {
    const { acme, accountId } = await developer();

    await put(accountId);
    await install(acme);
    await expect(tokenFor()).rejects.toMatchObject({ code: 'INVALID_CLIENT' });
    await expect(
      (await tokenFor(t.ids.acme)).plugins.registerManifest({ title: 'Core', version: '9' }),
    ).rejects.toMatchObject({ code: 'SERVICE_TOKEN_REQUIRED' });
  });

  it('has one secret at a time', async () => {
    const { acme, accountId } = await developer();
    const next = `${SECRET}-2`;

    await put(accountId);
    await install(acme);
    await put(accountId, { secretHash: sha256(next) });
    await expect(tokenFor(t.ids.acme)).rejects.toMatchObject({ code: 'INVALID_CLIENT' });
    await expect(tokenFor(t.ids.acme, next)).resolves.toBeDefined();
  });

  it('is left as it is by plans, which neither sell it nor turn it off', async () => {
    const { acme, accountId } = await developer();

    plans.sells(planned('hr'));
    plans.start();
    await put(accountId);
    await refreshAllEntitlements();
    expect(await installation()).toBeUndefined();

    await install(acme);
    await refreshAllEntitlements();
    expect(await installation()).toMatchObject({ status: 'active' });
    expect((await acme.saas.plan({})).plugins.map((plugin) => plugin.code)).toEqual(['hr']);
    await expect(acme.plugins.session({ name: 'visits' })).resolves.toBeDefined();

    const plugin = await tokenFor(t.ids.acme);

    await expect(plugin.customers.list({ limit: 1 })).resolves.toBeDefined();
    // Reading only would be a plan's doing too.
    await expect(plugin.plugins.signal({ topics: [] })).rejects.not.toMatchObject({
      code: 'NOT_IN_PLAN',
    });
  });

  it('gives its name back to the server’s own plugin', async () => {
    const { acme, accountId } = await developer();

    await put(accountId);
    await install(acme);
    config.pluginKeys.set('own-notes-key-0123456789abcdefghijklmnopqrst', 'visits');
    await syncPluginSecrets().finally(() =>
      config.pluginKeys.delete('own-notes-key-0123456789abcdefghijklmnopqrst'),
    );

    const [row] = await adminDb().select().from(plugins).where(eq(plugins.name, 'visits'));

    expect(row).toMatchObject({ publisher: null, audience: 'all', manifest: null });
    await expect(tokenFor(t.ids.acme)).rejects.toMatchObject({ code: 'INVALID_CLIENT' });
    expect(await schedules()).toEqual([]);
    await adminDb().delete(plugins).where(eq(plugins.name, 'visits'));
  });

  it('runs its jobs while it is there, and takes everything along when removed', async () => {
    const { acme, accountId } = await developer();

    await put(accountId);
    await install(acme);
    expect(await schedules()).toEqual(['visits/tidy']);
    expect(await kept.remove(KEEPER, 'visits')).toBe(true);
    expect(await schedules()).toEqual([]);
    expect(await installation()).toBeUndefined();
    expect(await kept.remove(KEEPER, 'visits')).toBe(false);
  });

  it('is listed only for people and workspaces that are there', async () => {
    const { accountId } = await developer();

    await put(accountId, {
      audience: [
        { orgId: 'gone', accountId },
        { orgId: t.ids.acme, accountId },
        { orgId: t.ids.initech, accountId: 'nobody' },
      ],
    });
    expect(await kept.audience(KEEPER, 'visits')).toEqual([{ orgId: t.ids.acme, accountId }]);
  });

  it('tells which workspaces a person owns now', async () => {
    const { accountId } = await developer();

    expect(await people.workspacesOwnedBy(accountId)).toEqual([
      { orgId: t.ids.acme, name: 'Acme' },
    ]);
    expect(await people.workspacesOwnedBy('nobody')).toEqual([]);
  });

  it('gives a kept value to one of two who take it at once', async () => {
    const values = store('developers');

    await values.set('code:1', { for: 'pat' });

    const taken = await Promise.all([values.take('code:1'), values.take('code:1')]);

    expect(taken.filter(Boolean)).toEqual([{ for: 'pat' }]);
    expect(await values.take('code:1')).toBeUndefined();
  });
});
