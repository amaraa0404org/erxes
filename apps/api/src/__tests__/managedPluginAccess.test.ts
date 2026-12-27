import { users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { decodeJwt } from 'jose';
import { describe, expect, it } from 'vite-plus/test';
import { extensionTools } from '~/extensions/tools';
import { loggedEmails } from '~/modules/email/email';
import { queue } from '~/modules/jobs/jobs';
import { adminDb, useTestDatabase } from './db';
import {
  install,
  KEEPER,
  listed,
  manifestWith,
  runs,
  SECRET,
  useManagedPlugin,
} from './managedPlugin.fixture';
import { verifyEmail } from './people';
import { pluginApi } from './pluginApi';
import { settle } from './settle';
import type { CoreClient } from './support';
import { SAM_INITECH } from './workspaces.fixture';

const REFUSED = { code: 'NOT_IN_PLAN' };

const forEverybody = (part: Record<string, unknown> = {}) => ({
  released: { ...manifestWith(part), audience: 'all' as const },
});

const accessIn = async (api: CoreClient) => {
  const { access, standing } = decodeJwt((await api.plugins.session({ name: 'visits' })).token);

  // The plugin's server hears about the workspace what its screens hear about the person.
  expect(standing ?? 'full').toBe(access);

  return access;
};

const count = async () =>
  (await extensionTools.installations.counts()).find(({ plugin }) => plugin === 'visits');

describe('a plugin that workspaces need access to', { timeout: 60_000 }, () => {
  useTestDatabase();

  const { t, kept, developer, put, tokenFor, installation } = useManagedPlugin();

  /** Somebody at their own workspace, listed for nothing. */
  const ownerOf = async (email: string, orgId: string) => {
    const browser = t.server.browser();

    await verifyEmail(browser.api, email);

    return browser.inOrg(orgId);
  };

  const sam = () => ownerOf(SAM_INITECH.email, t.ids.initech);

  const give = (access: 'full' | 'warning' | 'read_only' | 'off', orgId = t.ids.initech) =>
    kept.setAccess(KEEPER, 'visits', [{ orgId, access }]);

  const answerFor = (org: string) =>
    t.server.client().plugins.token({
      grant_type: 'client_credentials',
      client_id: 'visits',
      client_secret: SECRET,
      org,
    });

  it('stays for good where it ran before', async () => {
    const { accountId } = await developer();
    const initech = await sam();
    const globex = await ownerOf('boss@globex.mn', t.ids.globex);

    await put(accountId, forEverybody());
    await install(initech);
    // Nobody needs access yet, so nothing is said about it.
    expect(decodeJwt((await initech.plugins.session({ name: 'visits' })).token)).not.toHaveProperty(
      'standing',
    );
    expect(await kept.limitAccess(KEEPER, 'visits')).toEqual({ kept: 1 });
    // Said again, it lets nobody else in.
    await expect(install(globex)).rejects.toMatchObject(REFUSED);
    expect(await kept.limitAccess(KEEPER, 'visits')).toEqual({ kept: 1 });
    expect(await kept.accessIn(KEEPER, 'visits', t.ids.initech)).toEqual({
      access: 'full',
      kept: true,
    });
    expect(await kept.accessIn(KEEPER, 'visits', t.ids.globex)).toEqual({
      access: 'off',
      kept: false,
    });

    await give('off');
    expect(await accessIn(initech)).toBe('full');
    await initech.plugins.uninstall({ name: 'visits' });
    await install(initech);
    expect(await accessIn(initech)).toBe('full');
  });

  it('is installed, read, turned off and on as its extension says', async () => {
    const initech = await sam();

    // Before anybody can have it: the name is its publisher’s from here on.
    expect(await kept.limitAccess(KEEPER, 'visits')).toEqual({ kept: 0 });
    await expect(kept.limitAccess('another', 'visits')).rejects.toMatchObject({ code: 'TAKEN' });

    const { accountId } = await developer();

    await put(accountId, forEverybody());
    await expect(install(initech)).rejects.toMatchObject(REFUSED);
    expect(await installation(t.ids.initech)).toBeUndefined();

    expect(await kept.setAccess('another', 'visits', [])).toBe(false);
    expect(await give('full')).toBe(true);
    await install(initech);
    expect(await accessIn(initech)).toBe('full');
    await give('warning');
    expect(await accessIn(initech)).toBe('warning');

    const plugin = await tokenFor(t.ids.initech);

    expect(await answerFor(t.ids.initech)).toMatchObject({ standing: 'warning' });
    await give('read_only');
    expect(await answerFor(t.ids.initech)).toMatchObject({ standing: 'read_only' });
    expect(await accessIn(initech)).toBe('read_only');
    await expect(plugin.customers.list({ limit: 1 })).resolves.toMatchObject({ data: [] });
    await expect(plugin.customers.create({ firstName: 'Late' })).rejects.toMatchObject({
      code: 'READ_ONLY',
    });
    await expect(install(initech)).rejects.toMatchObject(REFUSED);

    await give('off');
    expect(await installation(t.ids.initech)).toMatchObject({ status: 'disabled' });
    await expect(plugin.customers.list({ limit: 1 })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(tokenFor(t.ids.initech)).rejects.toMatchObject({ code: 'NOT_INSTALLED' });
    await expect(initech.plugins.session({ name: 'visits' })).rejects.toMatchObject({
      code: 'NOT_INSTALLED',
    });
    await expect(install(initech)).rejects.toMatchObject(REFUSED);

    await give('full');
    expect(await listed(initech)).toMatchObject({
      installation: { status: 'active', grantedScopes: ['customers:read'], statusReason: null },
    });

    // Somebody there removed it: access alone doesn't bring it back.
    await initech.plugins.uninstall({ name: 'visits' });
    await give('off');
    await give('full');
    expect(await installation(t.ids.initech)).toMatchObject({ status: 'disabled' });
    await install(initech);
  });

  it('comes back in the version it had when a newer one asks for more', async () => {
    const { accountId } = await developer();
    const initech = await sam();
    const next = manifestWith({ version: '2', scopes: ['customers:read', 'users:read'] });

    await put(accountId, forEverybody());
    await kept.limitAccess(KEEPER, 'visits');
    await give('full');
    await install(initech);
    await give('off');
    await put(accountId, { ...next, released: { ...next, audience: 'all' } });
    await give('full');
    expect(await runs(initech)).toMatchObject({ version: '1' });
    expect(await listed(initech)).toMatchObject({ needsApproval: true });
  });

  it('asks nothing of its own people, whose workspaces count for nothing', async () => {
    const { acme, accountId } = await developer();
    const initech = await sam();

    await put(accountId, forEverybody());
    await kept.limitAccess(KEEPER, 'visits');
    await install(acme);
    expect(await accessIn(acme)).toBe('full');
    expect(await count()).toBeUndefined();
    await give('full');
    await install(initech);
    expect(await count()).toMatchObject({ installs: 1, active: 1 });
  });

  it('tells its server alone who pays: not its own people, nor who had it before', async () => {
    const { acme, accountId } = await developer();
    const initech = await sam();
    const globex = await ownerOf('boss@globex.mn', t.ids.globex);

    const paysIn = async (org: string) => {
      const { standing, pays } = await answerFor(org);

      return [standing, pays];
    };

    await put(accountId, forEverybody());
    await install(globex);
    expect(await paysIn(t.ids.globex)).toEqual([undefined, undefined]);

    await kept.limitAccess(KEEPER, 'visits');
    await install(acme);
    await give('full');
    await install(initech);
    expect(await paysIn(t.ids.initech)).toEqual(['full', true]);
    expect(await paysIn(t.ids.globex)).toEqual(['full', undefined]);
    expect(await paysIn(t.ids.acme)).toEqual(['full', undefined]);

    // Its extension's word changes nothing for those two.
    await give('full', t.ids.globex);
    await give('full', t.ids.acme);
    expect(await paysIn(t.ids.globex)).toEqual(['full', undefined]);
    expect(await paysIn(t.ids.acme)).toEqual(['full', undefined]);

    // A member's browser holds the first, and the plugin's code may come to hold the second.
    const { token } = await initech.plugins.session({ name: 'visits' });
    const { access_token } = await answerFor(t.ids.initech);

    expect(decodeJwt(token)).toMatchObject({ standing: 'full' });
    expect(decodeJwt(token)).not.toHaveProperty('pays');
    expect(decodeJwt(access_token)).not.toHaveProperty('pays');

    await give('warning');
    expect(await paysIn(t.ids.initech)).toEqual(['warning', true]);
    await give('read_only');
    expect(await paysIn(t.ids.initech)).toEqual(['read_only', undefined]);
    await give('full');
    expect(await paysIn(t.ids.initech)).toEqual(['full', true]);

    // Free again, and then not: whoever has it by then keeps it.
    await kept.openAccess(KEEPER, 'visits');
    expect(await paysIn(t.ids.initech)).toEqual([undefined, undefined]);
    await kept.limitAccess(KEEPER, 'visits');
    expect(await paysIn(t.ids.initech)).toEqual(['full', undefined]);
  });

  it('is everybody’s again once it needs no access', async () => {
    const { accountId } = await developer();
    const initech = await sam();
    const globex = await ownerOf('boss@globex.mn', t.ids.globex);

    await put(accountId, forEverybody());
    await kept.limitAccess(KEEPER, 'visits');
    await give('read_only');
    await kept.openAccess(KEEPER, 'visits');
    await install(initech);
    await install(globex);
    expect(await accessIn(initech)).toBe('full');

    // Needing it again, it stays with both.
    expect(await kept.limitAccess(KEEPER, 'visits')).toEqual({ kept: 2 });
  });

  it('leaves nobody without what they installed at that very moment', async () => {
    const { accountId } = await developer();
    const initech = await sam();
    const globex = await ownerOf('boss@globex.mn', t.ids.globex);

    await put(accountId, forEverybody());

    const [first, second] = await Promise.allSettled([
      install(initech),
      install(globex),
      kept.limitAccess(KEEPER, 'visits'),
    ]);

    const has = async (orgId: string) => (await kept.accessIn(KEEPER, 'visits', orgId))?.kept;

    expect(await has(t.ids.initech)).toBe(first.status === 'fulfilled');
    expect(await has(t.ids.globex)).toBe(second.status === 'fulfilled');
  });

  it('tells its server what it may do there with every job', async () => {
    const { accountId } = await developer();
    const initech = await sam();
    const api = await pluginApi(t.server.url(''), 'visits');
    const at = { url: api.url.replace('127.0.0.1', 'localhost') };

    const due = async () => {
      const schedule = (await queue().getSchedules('plugin.cron')).find(
        ({ key }) => key === 'visits/tidy',
      );

      await queue().send('plugin.cron', schedule?.data ?? null, { singletonKey: schedule?.key });
      await settle();

      return api.jobRequests
        .splice(0)
        .map(({ authorization }) => decodeJwt(authorization?.slice(7) ?? '')['standing']);
    };

    await put(accountId, { ...manifestWith({ api: at }), ...forEverybody({ api: at }) });
    await kept.limitAccess(KEEPER, 'visits');
    await give('full');
    await install(initech);
    expect(await due()).toEqual(['full']);
    await give('read_only');
    expect(await due()).toEqual(['read_only']);
    await give('off');
    expect(await due()).toEqual([]);
    expect(api.rejected).toEqual([]);
    await api.close();
  });
});

describe('a notice to a workspace', () => {
  useTestDatabase();

  const { t } = useManagedPlugin();
  const { workspaces } = extensionTools;

  const NOTICE = {
    key: 'visits:due:1',
    en: { title: 'Visits renews on 3 January', body: '29,000₮ a month' },
    mn: { title: 'Visits 1-р сарын 3-нд сунгагдана', body: 'Сард 29,000₮' },
    link: '/marketplace?view=yours',
  };

  it('reaches whoever may install plugins there, once, and nobody else', async () => {
    const boss = t.server.browser();

    await verifyEmail(boss.api, 'boss@globex.mn');

    const { browser } = await t
      .patEverywhere()
      .then((pat) => ({ browser: pat.inOrg(t.ids.globex) }));

    // Whoever turned everything off hears it too.
    await adminDb()
      .update(users)
      .set({ notificationSettings: { email: false, muted: ['core'] } })
      .where(eq(users.id, t.ids.globexOwner));
    loggedEmails.length = 0;
    await workspaces.tell(t.ids.globex, NOTICE);
    await workspaces.tell(t.ids.globex, NOTICE);
    await settle();

    const { data } = await boss.inOrg(t.ids.globex).notifications.list({ limit: 10 });
    const told = data.filter(({ kind }) => kind === 'core.workspace.notice');

    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      title: NOTICE.en.title,
      link: NOTICE.link,
      data: { mn: NOTICE.mn },
    });
    expect(
      (await browser.notifications.list({ limit: 10 })).data.filter(
        ({ kind }) => kind === 'core.workspace.notice',
      ),
    ).toEqual([]);
    expect(
      loggedEmails.map(({ to, subject }) => ({ to, subject })).filter(({ to }) => to.includes('@')),
    ).toEqual([{ to: 'boss@globex.mn', subject: `${NOTICE.en.title} · Globex` }]);
    expect(loggedEmails[0]?.html).toContain(`/o/${t.ids.globex}${NOTICE.link}`);

    // Their own language wins over the workspace's country.
    loggedEmails.length = 0;
    await boss.api.personal.update({ language: 'mn' });
    await workspaces.tell(t.ids.globex, { ...NOTICE, key: 'visits:due:2' });
    await settle();
    expect(loggedEmails).toMatchObject([{ subject: `${NOTICE.mn.title} · Globex` }]);
  });
});
