import { accountMembers } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { adminDb, useTestDatabase } from './db';
import {
  KEEPER,
  MANIFEST,
  manifestWith,
  install,
  listed,
  useManagedPlugin,
} from './managedPlugin.fixture';
import { verifyEmail } from './people';
import { SAM_INITECH } from './workspaces.fixture';

describe('who a plugin an extension keeps is for, and what it may do', () => {
  useTestDatabase();

  const { t, kept, notFound, developer, put, tokenFor, installation } = useManagedPlugin();

  it('is seen and installed by the listed person in the listed workspace only', async () => {
    const { browser, acme, accountId } = await developer();

    await put(accountId);

    expect(await listed(acme)).toMatchObject({
      publisher: KEEPER,
      installation: null,
      requestedScopes: ['customers:read'],
      manifest: { network: ['api.example.com'], frame: MANIFEST.frame },
    });

    // The same person where they are a member, and another owner in a workspace of their own.
    const globex = browser.inOrg(t.ids.globex);
    const sam = t.server.browser();

    await verifyEmail(sam.api, SAM_INITECH.email);

    const initech = sam.inOrg(t.ids.initech);

    expect(await listed(globex)).toBeUndefined();
    expect(await listed(initech)).toBeUndefined();

    // What they get is what a name that doesn't exist gets.
    const unknown = await initech.plugins
      .install({ name: 'nothing', scopes: [] })
      .catch((error: unknown) => error);

    await expect(install(initech)).rejects.toMatchObject(notFound);
    expect(unknown).toMatchObject(notFound);
    await expect(initech.plugins.uninstall({ name: 'visits' })).rejects.toMatchObject(notFound);
    await expect(initech.plugins.session({ name: 'visits' })).rejects.toMatchObject({
      code: 'NOT_INSTALLED',
    });
    await expect(tokenFor(t.ids.initech)).rejects.toMatchObject({ code: 'NOT_INSTALLED' });
    await expect(install(acme)).resolves.toMatchObject({ installation: { status: 'active' } });
  });

  it('is not shown to another owner of that workspace until it is installed', async () => {
    const { acme, accountId } = await developer();

    await put(accountId);

    const colleague = t.server.client({ user: t.ids.patAcme, org: t.ids.acme });

    // The same member without their account: a token signed for the workspace alone keeps them.
    expect(await listed(colleague)).toBeDefined();
    await adminDb().delete(accountMembers).where(eq(accountMembers.orgId, t.ids.acme));
    expect(await listed(colleague)).toBeUndefined();
    await expect(install(colleague)).rejects.toMatchObject(notFound);
    expect(acme).toBeDefined();
  });

  it('is refused to a member who may not install, to keys, and to a call that saw no scopes', async () => {
    const { browser, acme, accountId } = await developer();

    await put(accountId, { audience: [{ orgId: t.ids.globex, accountId }] });

    const globex = browser.inOrg(t.ids.globex);

    // Listed there, still a plain member.
    expect(await listed(globex)).toBeDefined();
    await expect(install(globex)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    await put(accountId);
    await expect(acme.plugins.install({ name: 'visits' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });

    const { key } = await acme.apiKeys.create({
      name: 'Manager',
      kind: 'management',
      areas: { plugins: 'write' },
      lifetimeDays: 30,
    });

    const byKey = t.server.client(key);

    expect(await listed(byKey)).toBeUndefined();
    await expect(install(byKey)).rejects.toMatchObject(notFound);
    await install(acme);
    await expect(install(byKey)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });

  it('gets the scopes the person said yes to, and waits for the rest', async () => {
    const { acme, accountId } = await developer();

    config.plugins.autoInstall = true;
    await put(accountId);
    // Nobody installs it for them.
    expect(await installation()).toBeUndefined();

    // A version that asks for more lands between seeing it and installing it.
    await put(accountId, manifestWith({ version: '2', scopes: ['customers:read', 'users:read'] }));
    expect(await install(acme)).toMatchObject({
      needsApproval: true,
      installation: { grantedScopes: ['customers:read'] },
    });

    const plugin = await tokenFor(t.ids.acme);

    await expect(plugin.customers.list({ limit: 1 })).resolves.toBeDefined();
    await expect(plugin.users.list({ limit: 1 })).rejects.toMatchObject({ code: 'SCOPE_REQUIRED' });

    // The next version doesn't get them either.
    await put(accountId, manifestWith({ version: '3', scopes: ['customers:read', 'users:read'] }));
    expect((await installation())?.grantedScopes).toEqual(['customers:read']);

    // One the plugin never asked for can't be granted.
    await install(acme, ['customers:read', 'users:read', 'users:write']);
    expect((await installation())?.grantedScopes).toEqual(['customers:read', 'users:read']);
    await expect(plugin.users.list({ limit: 1 })).resolves.toBeDefined();
  });

  it('stops at once where its listing ends, and when it is off', async () => {
    const { acme, accountId } = await developer();

    await put(accountId);
    await install(acme);

    const plugin = await tokenFor(t.ids.acme);

    await expect(acme.plugins.session({ name: 'visits' })).resolves.toBeDefined();

    await put(accountId, { disabled: true });
    await expect(plugin.customers.list({ limit: 1 })).rejects.toMatchObject({ status: 401 });
    await expect(acme.plugins.session({ name: 'visits' })).rejects.toMatchObject({
      code: 'NOT_INSTALLED',
    });
    // It keeps its place, asks for nothing, and may go.
    expect(await listed(acme)).toMatchObject({
      stopped: true,
      needsApproval: false,
      installation: { status: 'active' },
    });

    await put(accountId);
    expect(await listed(acme)).toMatchObject({ stopped: false });
    await expect(plugin.customers.list({ limit: 1 })).resolves.toBeDefined();

    expect(await kept.installedIn(KEEPER, 'visits')).toEqual([t.ids.acme]);
    await kept.withdraw('someone-else', 'visits', [t.ids.acme]);
    expect(await kept.installedIn(KEEPER, 'visits')).toEqual([t.ids.acme]);
    await kept.withdraw(KEEPER, 'visits', [t.ids.acme]);

    await expect(plugin.customers.list({ limit: 1 })).rejects.toMatchObject({ status: 401 });
    await expect(tokenFor(t.ids.acme)).rejects.toMatchObject({ code: 'NOT_INSTALLED' });
    await expect(acme.plugins.session({ name: 'visits' })).rejects.toMatchObject({
      code: 'NOT_INSTALLED',
    });
    expect(await listed(acme)).toBeUndefined();
    expect(await kept.audience(KEEPER, 'visits')).toEqual([]);
    expect(await installation()).toMatchObject({
      status: 'disabled',
      statusReason: 'No longer shared with this workspace',
    });

    // Listed again, it waits to be installed again.
    await put(accountId);
    expect(await listed(acme)).toMatchObject({ installation: { status: 'disabled' } });
  });

  it('while it is off is offered to nobody new, and can be uninstalled', async () => {
    const { acme, accountId } = await developer();

    await put(accountId, { disabled: true });
    expect(await listed(acme)).toBeUndefined();
    await expect(install(acme)).rejects.toMatchObject(notFound);

    await put(accountId);
    await install(acme);
    await put(accountId, { disabled: true });
    await expect(install(acme)).rejects.toMatchObject(notFound);

    await expect(acme.plugins.uninstall({ name: 'visits' })).resolves.toMatchObject({
      stopped: false,
      installation: { status: 'disabled' },
    });
    expect(await listed(acme)).toBeUndefined();
  });
});
