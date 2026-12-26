import { pluginInstallations, pluginVersions } from '@erxes/core-db';
import { decodeJwt } from 'jose';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { queue } from '~/modules/jobs/jobs';
import { adminDb, useTestDatabase } from './db';
import {
  install,
  KEEPER,
  listed,
  MANIFEST,
  manifestWith,
  runs,
  schedules,
  useManagedPlugin,
} from './managedPlugin.fixture';
import { verifyEmail } from './people';
import { pluginApi } from './pluginApi';
import { settle } from './settle';
import { SAM_INITECH } from './workspaces.fixture';

/** A version for those who aren't listed, and who of them may install it. */
const released = (
  part: Record<string, unknown> = {},
  audience: 'all' | 'link' | 'listed' = 'all',
) => ({ released: { ...manifestWith(part), audience } });

const V1 = { version: '1', sites: ['api.example.com'] };

describe(
  'the version of an extension’s plugin that each workspace runs',
  { timeout: 60_000 },
  () => {
    useTestDatabase();

    const { t, kept, notFound, developer, put, tokenFor, installation } = useManagedPlugin();

    /** Sam, who owns Initech and is listed for nothing. */
    const stranger = async () => {
      const sam = t.server.browser();

      await verifyEmail(sam.api, SAM_INITECH.email);

      return sam.inOrg(t.ids.initech);
    };

    it('gives the listed the newest and everybody else the released one', async () => {
      const { acme, accountId } = await developer();
      const initech = await stranger();

      await put(accountId);
      await expect(install(initech)).rejects.toMatchObject(notFound);
      await install(acme);
      await put(accountId, { ...manifestWith({ version: '2', title: 'Notes 2' }), ...released() });

      expect(await listed(initech)).toMatchObject({ manifest: { title: 'Notes', version: '1' } });
      await install(initech);
      expect(await runs(initech)).toEqual(V1);
      expect(await runs(acme)).toEqual({ ...V1, version: '2' });
      expect(await listed(acme)).toMatchObject({ manifest: { title: 'Notes 2' } });
      expect(
        (await kept.versionsIn(KEEPER, 'visits')).toSorted((a, b) =>
          a.version.localeCompare(b.version),
        ),
      ).toEqual([
        { version: '1', workspaces: 1 },
        { version: '2', workspaces: 1 },
      ]);

      // The next one goes out too: the same permissions, so it is there at once.
      await put(accountId, { ...manifestWith({ version: '2' }), ...released({ version: '2' }) });
      expect(await runs(initech)).toEqual({ ...V1, version: '2' });
      expect(await listed(initech)).toMatchObject({ needsApproval: false });
      expect(await adminDb().select().from(pluginVersions)).toHaveLength(1);
    });

    it.each([
      [
        'scope',
        { scopes: ['customers:read', 'users:read'] },
        { requestedScopes: ['customers:read', 'users:read'] },
      ],
      [
        'site',
        { network: ['api.example.com', 'elsewhere.example.com'] },
        { requestedSites: ['api.example.com', 'elsewhere.example.com'] },
      ],
    ] as const)(
      'keeps the version a workspace has until its owner says yes to a new %s',
      async (_what, more, shown) => {
        const { acme, accountId } = await developer();
        const initech = await stranger();
        const next = manifestWith({ version: '2', ...more });

        await put(accountId, released());
        await install(acme);
        await install(initech);
        await put(accountId, { ...next, released: { ...next, audience: 'all' } });

        // The developer's own workspace runs it at once, without what is new.
        expect(await runs(acme)).toEqual({ ...V1, version: '2' });
        expect(await runs(initech)).toEqual(V1);

        const waiting = await listed(initech);

        expect(waiting).toMatchObject({
          needsApproval: true,
          manifest: { version: '1' },
          ...shown,
        });

        // A later version that asks for the same waits too, and the old one is kept while it is used.
        await put(accountId, {
          ...manifestWith({ version: '3', ...more }),
          ...released({ version: '3', ...more }),
        });
        expect(await runs(initech)).toEqual(V1);

        const plugin = await tokenFor(t.ids.initech);

        await expect(plugin.users.list({ limit: 1 })).rejects.toMatchObject({
          code: 'SCOPE_REQUIRED',
        });

        await install(initech, waiting?.requestedScopes, waiting?.requestedSites);
        expect(await runs(initech)).toEqual({ version: '3', sites: waiting?.requestedSites });
        expect(await listed(initech)).toMatchObject({
          needsApproval: false,
          manifest: { version: '3' },
        });

        // Taking something back needs nobody.
        await put(accountId, {
          ...manifestWith({ version: '4', scopes: [], network: [] }),
          ...released({ version: '4', scopes: [], network: [] }),
        });
        expect(await runs(initech)).toEqual({ version: '4', sites: [] });
      },
    );

    it('calls no site the person was not shown', async () => {
      const { acme, accountId } = await developer();

      await put(accountId);
      await acme.plugins.install({ name: 'visits', scopes: MANIFEST.scopes });
      expect(await runs(acme)).toEqual({ version: '1', sites: [] });
      expect(await listed(acme)).toMatchObject({ needsApproval: true });

      await install(acme, MANIFEST.scopes, ['api.example.com', 'never-asked.example.com']);
      expect(await runs(acme)).toEqual(V1);
      expect(await installation()).toMatchObject({ grantedSites: ['api.example.com'] });
    });

    it('is found by its link when it is in no list, and by nobody new once that ends', async () => {
      const { accountId } = await developer();
      const initech = await stranger();
      const globex = t.server.client({ user: t.ids.globexOwner, org: t.ids.globex });

      await put(accountId, released({}, 'link'));
      expect(await listed(initech)).toBeUndefined();
      expect(await initech.plugins.get({ name: 'visits' })).toMatchObject({
        byLink: true,
        installation: null,
      });
      await install(initech);
      expect(await listed(initech)).toMatchObject({ installation: { status: 'active' } });

      await put(accountId, {
        ...manifestWith({ version: '2' }),
        ...released({ version: '2' }, 'listed'),
      });
      // It stays where it is, and still gets what is released.
      expect(await runs(initech)).toEqual({ ...V1, version: '2' });
      await expect(globex.plugins.get({ name: 'visits' })).rejects.toMatchObject(notFound);
      await expect(install(globex)).rejects.toMatchObject(notFound);
      await initech.plugins.uninstall({ name: 'visits' });
      await expect(install(initech)).rejects.toMatchObject(notFound);

      // Without a release it is the listed people's alone again.
      await put(accountId, released());
      await install(initech);
      await put(accountId);
      expect(await installation(t.ids.initech)).toMatchObject({ status: 'disabled' });
    });

    it('takes a version that was never released from a workspace that is no longer listed', async () => {
      const { acme, accountId } = await developer();

      await put(accountId, {
        ...manifestWith({ version: '2', network: ['api.example.com', 'new.example.com'] }),
        ...released({ network: [] }),
      });
      await install(acme, MANIFEST.scopes, ['api.example.com', 'new.example.com']);
      expect(await runs(acme)).toMatchObject({ version: '2' });

      await kept.withdraw(KEEPER, 'visits', [t.ids.acme]);
      expect(await runs(acme)).toEqual({ version: '1', sites: [] });
      expect(await kept.audience(KEEPER, 'visits')).toEqual([]);

      // What it installs from now on is the released one.
      await acme.plugins.uninstall({ name: 'visits' });
      expect(await listed(acme)).toMatchObject({ manifest: { version: '1' }, requestedSites: [] });
    });

    it('holds a workspace on a version kept for it alone, until that ends', async () => {
      const { acme, accountId } = await developer();
      const initech = await stranger();
      const tried = manifestWith({ version: '3', scopes: ['customers:read', 'users:read'] });
      const trials = [{ ...tried, audience: [{ orgId: t.ids.acme, accountId }] }];
      const newest = manifestWith({ version: '4' });

      // Nothing is released, and the newest isn't what they see.
      await put(accountId, { ...newest, trials });
      expect(await listed(initech)).toBeUndefined();
      expect(await listed(acme)).toMatchObject({
        manifest: { version: '3' },
        requestedScopes: ['customers:read', 'users:read'],
      });
      await install(acme, ['customers:read', 'users:read']);
      expect(await runs(acme)).toEqual({ ...V1, version: '3' });

      // Nor do they follow what is released meanwhile.
      await put(accountId, { ...newest, ...released(), trials });
      await install(initech);
      expect(await runs(acme)).toEqual({ ...V1, version: '3' });
      expect(await runs(initech)).toEqual(V1);

      // Afterwards they are like everybody else, or on the newest when they are its developer.
      await put(accountId, { ...newest, ...released(), audience: [] });
      expect(await runs(acme)).toEqual(V1);
      await put(accountId, { ...newest, ...released() });
      expect(await runs(acme)).toEqual({ ...V1, version: '4' });
      expect(
        (await adminDb().select().from(pluginVersions)).map(({ version }) => version).toSorted(),
      ).toEqual(['1', '4']);

      await put(accountId, { ...newest, audience: [], trials });
      await put(accountId, { ...newest, audience: [] });
      expect(await installation()).toMatchObject({ status: 'disabled' });
    });

    it('names the version in every call core makes, and times each one’s jobs', async () => {
      const { acme, accountId } = await developer();
      const initech = await stranger();
      const api = await pluginApi(t.server.url(''), 'visits');
      const at = { url: api.url.replace('127.0.0.1', 'localhost') };

      const claims = () =>
        api.jobRequests.splice(0).map(({ authorization }) => {
          const { org, version, sites } = decodeJwt(authorization?.slice(7) ?? '');

          return { org, version, sites };
        });

      const later = {
        version: '2',
        api: at,
        network: [],
        jobs: [
          { name: 'tidy', cron: '0 5 * * *' },
          { name: 'count', onInstall: true },
        ],
      };

      await put(accountId, { ...manifestWith({ api: at }), ...released({ api: at }) });
      await install(acme);
      await install(initech);
      await put(accountId, { ...manifestWith(later), ...released({ api: at }) });
      await settle();

      // Its first `onInstall` job runs where that version is, and nowhere else.
      expect(claims()).toEqual([{ org: t.ids.acme, version: '2', sites: [] }]);

      const timed = (await queue().getSchedules('plugin.cron')).filter(({ key }) =>
        key.startsWith('visits/'),
      );

      expect(timed.map(({ cron }) => cron).toSorted()).toEqual(['0 3 * * *', '0 5 * * *']);

      const due = async (cron: string) => {
        const schedule = timed.find((one) => one.cron === cron);

        await queue().send('plugin.cron', schedule?.data ?? null, { singletonKey: schedule?.key });
        await settle();

        return claims();
      };

      expect(await due('0 3 * * *')).toEqual([{ org: t.ids.initech, ...V1 }]);
      expect(await due('0 5 * * *')).toEqual([{ org: t.ids.acme, version: '2', sites: [] }]);

      await put(accountId, { ...manifestWith(later), ...released(later) });
      expect(await schedules()).toEqual(['visits/tidy']);
      expect(api.rejected).toEqual([]);
      await api.close();
    });

    it('runs what is released where an earlier core installed it', async () => {
      const { accountId } = await developer();
      const initech = await stranger();

      await put(accountId, { ...manifestWith({ version: '2' }), ...released() });
      await install(initech);
      await adminDb()
        .update(pluginInstallations)
        .set({ version: null, grantedSites: sql`'{}'` })
        .where(eq(pluginInstallations.plugin, 'visits'));

      expect(await runs(initech)).toEqual({ version: '1', sites: [] });
      expect(await listed(initech)).toMatchObject({ needsApproval: true });
    });
  },
);
