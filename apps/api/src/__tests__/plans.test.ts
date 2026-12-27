import { users } from '@erxes/core-db';
import { verifyPluginSession } from '@erxes/plugin-sdk';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { planned, usePlanSource } from './planSource';
import { HR_SECRET } from './plugin';
import { useTestServer } from './support';

describe('plans decided by an extension', { timeout: 300_000 }, () => {
  useTestDatabase();

  const server = useTestServer();
  const source = usePlanSource();

  let org = '';
  let owner = server.client();

  /** A new workspace and its owner's client. */
  const workspace = async (name: string) => {
    const { orgId } = await allWorkspaces.create({
      name,
      subdomain: name.toLowerCase(),
      owner: { email: `owner@${name.toLowerCase()}.mn` },
    });

    const [user] = await adminDb()
      .select({ id: users.id })
      .from(users)
      .where(eq(users.orgId, orgId));

    return { orgId, owner: server.client({ user: user?.id ?? '', org: orgId }) };
  };

  const refresh = () => allWorkspaces.refreshPlan(org);
  const hr = async (orgId = org) => server.client(await server.pluginToken(undefined, orgId));
  const plan = () => owner.saas.plan({});
  const hrEntry = async () => (await plan()).plugins.find((item) => item.code === 'hr');

  const hrInstallation = async () =>
    (await owner.plugins.list({})).data.find((item) => item.name === 'hr');

  /** The status the plugin token endpoint answers for the organisation. */
  const tokenStatus = () =>
    server.pluginToken(undefined, org).then(
      () => 200,
      (error: { status: number }) => error.status,
    );

  const scopesIn = async (orgId: string) => {
    const token = await server.client().plugins.token({
      grant_type: 'client_credentials',
      client_id: 'hr',
      client_secret: HR_SECRET,
      org: orgId,
    });

    return token.scope?.split(' ') ?? [];
  };

  it('without one, every workspace has every plugin at its top tier', async () => {
    const plain = await workspace('Plain');

    expect(await plain.owner.saas.plan({})).toMatchObject({
      saas: false,
      plugins: [],
      checkedAt: null,
    });
    await plain.owner.plugins.install({ name: 'hr' });
    expect(await (await hr(plain.orgId)).saas.pluginPlan({})).toEqual({
      saas: false,
      tier: 'pro',
      status: null,
      access: 'full',
      readOnlyUntil: null,
      bundles: [],
    });

    const { token } = await plain.owner.plugins.session({ name: 'hr' });

    expect(
      await verifyPluginSession(token, { coreUrl: server.url(''), plugin: 'hr' }),
    ).toMatchObject({ tier: 'pro', access: 'full', saas: false, bundles: [] });
  });

  it('installs what the plan has, at its tier, and tells the plugin its bundles', async () => {
    source.start();
    source.sellsBundles(['team-3', 'team-3'], planned('hr', 'starter'));

    const cloud = await workspace('Cloud');

    org = cloud.orgId;
    owner = cloud.owner;

    expect(await plan()).toMatchObject({
      saas: true,
      pluginsManaged: true,
      organizationStatus: 'active',
      plugins: [{ code: 'hr', tier: 'starter', status: 'active', access: 'full', installed: true }],
    });
    expect(source.read.at(-1)).toEqual({ orgId: org, name: 'Cloud', subdomain: 'cloud' });
    expect(await (await hr()).saas.pluginPlan({})).toMatchObject({
      saas: true,
      tier: 'starter',
      access: 'full',
      bundles: ['team-3', 'team-3'],
    });
  });

  it('keeps the last answer when the plan cannot be read', async () => {
    source.fails();
    await refresh();

    expect(await hrEntry()).toMatchObject({ tier: 'starter', access: 'full' });
    expect(await tokenStatus()).toBe(200);
  });

  it('only warns while a payment is retried: the plugin still writes', async () => {
    source.sells(planned('hr', 'plus', 'past_due'));
    await refresh();
    expect(await hrEntry()).toMatchObject({ status: 'past_due', access: 'warning' });

    const plugin = await hr();
    const { user } = await owner.auth.me({});

    expect(await plugin.saas.pluginPlan({})).toMatchObject({ access: 'warning' });
    expect(
      await plugin.notifications.create({ userIds: [user.id], kind: 'hr.ping', title: 'x' }),
    ).toMatchObject({ created: 1 });
  });

  it('makes a plugin that leaves the plan read-only, then off, and back when bought again', async () => {
    source.sells();
    await refresh();

    const lapsed = await hrEntry();

    expect(lapsed).toMatchObject({ code: 'hr', tier: null, access: 'read_only' });
    expect(lapsed?.readOnlyUntil).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // Reads yes, changes no.
    const plugin = await hr();

    expect(await plugin.saas.pluginPlan({})).toMatchObject({ access: 'read_only' });
    await expect(
      plugin.notifications.create({ userIds: [], kind: 'hr.ping', title: 'x' }),
    ).rejects.toMatchObject({ code: 'READ_ONLY' });
    await expect(owner.plugins.install({ name: 'hr' })).rejects.toMatchObject({
      code: 'NOT_IN_PLAN',
    });

    // The grace period ends (as if 8 days passed): turned off at the next check.
    await adminDb().execute(
      sql`update core_entitlements set lapsed = jsonb_build_object('hr', (now() - interval '8 days')::text) where org_id = ${org}`,
    );

    // A source that gives more days keeps it readable for longer.
    source.start(30);
    await refresh();
    expect(await hrEntry()).toMatchObject({ access: 'read_only' });

    // So does the server's own rule, over what the source says.
    source.start();
    await allWorkspaces.setRules({ unpaidGraceDays: 10 });
    await refresh();
    expect(await hrEntry()).toMatchObject({ access: 'read_only' });

    await allWorkspaces.setRules({ unpaidGraceDays: 7 });
    await refresh();
    expect(await hrInstallation()).toMatchObject({
      installation: { status: 'disabled', statusReason: 'Not in your plan' },
    });
    expect(await tokenStatus()).not.toBe(200);

    source.sells(planned('hr', 'pro'));
    await refresh();
    expect((await plan()).plugins).toMatchObject([
      { code: 'hr', tier: 'pro', access: 'full', installed: true },
    ]);
    expect(await tokenStatus()).toBe(200);
  });

  it('grants a planned plugin everything it asks for, without an approval', async () => {
    // A newer version asks to use the Facebook connection: granted where the plan installed it.
    await server.client(await server.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '9.0.0',
      scopes: ['notifications:write'],
      connections: [{ integration: 'facebook', reason: 'Messenger in the inbox' }],
    });

    expect(await hrInstallation()).toMatchObject({ needsApproval: false });
    expect(await scopesIn(org)).toContain('uses:facebook');

    const second = await workspace('Second');

    // Its plan is read the first time somebody uses it.
    await second.owner.auth.me({});
    expect(await scopesIn(second.orgId)).toEqual(
      expect.arrayContaining(['notifications:write', 'uses:facebook']),
    );
  });

  it('lets nobody into a closed workspace but to its plan', async () => {
    const plugin = await hr();
    const closed = { code: 'ORGANIZATION_DISABLED' };

    await allWorkspaces.setStatus(org, 'suspended', { reason: 'Unpaid' });

    await expect(owner.customers.list({})).rejects.toMatchObject(closed);
    expect(await plan()).toMatchObject({ organizationStatus: 'suspended' });
    expect(await owner.extensions.slots({})).toEqual({
      store: null,
      marketplace: [],
      plugin: [],
      billing: null,
      credits: null,
      contactHost: null,
    });
    await expect(plugin.saas.pluginPlan({})).rejects.toMatchObject(closed);

    await allWorkspaces.setStatus(org, 'active');

    expect((await owner.customers.list({})).totalCount).toBe(0);
    expect(await hrEntry()).toMatchObject({ tier: 'pro', access: 'full' });
  });

  it('gives every plugin back once the server has no plan source', async () => {
    source.sells();
    await refresh();
    expect(await hrEntry()).toMatchObject({ access: 'read_only' });

    const { useExtensions } = await import('~/extensions/extensions');

    useExtensions([]);
    expect(await plan()).toMatchObject({ saas: false, plugins: [] });
    expect(await (await hr()).saas.pluginPlan({})).toMatchObject({ tier: 'pro', access: 'full' });
  });
});
