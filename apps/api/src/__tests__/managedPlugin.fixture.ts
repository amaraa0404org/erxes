import { accountMembers, pluginInstallations } from '@erxes/core-db';
import type { ManagedPlugin } from '@erxes/extension';
import { and, eq } from 'drizzle-orm';
import { decodeJwt } from 'jose';
import { afterEach, beforeEach } from 'vite-plus/test';
import { extensionTools } from '~/extensions/tools';
import { sha256 } from '~/lib/crypto';
import { queue } from '~/modules/jobs/jobs';
import { adminDb } from './db';
import { usePlanSource } from './planSource';
import { useExtensions } from '~/extensions/extensions';
import type { CoreClient } from './support';
import { useWorkspaces } from './workspaces.fixture';

export const SECRET = 'stranger-secret-0123456789abcdefghijklmnopqrstuvwxyz';
export const KEEPER = 'dev';

export const MANIFEST = {
  title: 'Notes',
  version: '1',
  api: { url: 'https://runtime.example.com/p/visits' },
  scopes: ['customers:read'],
  network: ['api.example.com'],
  subscriptions: ['core.customer.*'],
  jobs: [{ name: 'tidy', cron: '0 3 * * *' }],
  publicPaths: ['/hook'],
  frame: {
    url: 'https://runtime.example.com/ui/visits/abc/',
    pages: [{ path: 'all', title: 'Notes', icon: 'notes' }],
  },
};

const accountAt = async (orgId: string, userId: string) => {
  const [row] = await adminDb()
    .select({ accountId: accountMembers.accountId })
    .from(accountMembers)
    .where(and(eq(accountMembers.orgId, orgId), eq(accountMembers.userId, userId)));

  return row?.accountId ?? '';
};

export const manifestWith = (part: Record<string, unknown>) => ({
  manifest: { ...MANIFEST, ...part },
});

export const install = (
  api: CoreClient,
  scopes: string[] = MANIFEST.scopes,
  sites: string[] = MANIFEST.network,
) => api.plugins.install({ name: 'visits', scopes, sites });

/** What core tells the plugin's server when a member opens it: which version, with which sites. */
export const runs = async (api: CoreClient) => {
  const { version, sites } = decodeJwt((await api.plugins.session({ name: 'visits' })).token);

  return { version, sites };
};

export const listed = async (api: CoreClient) =>
  (await api.plugins.list({})).data.find((plugin) => plugin.name === 'visits');

export const schedules = async () =>
  (await queue().getSchedules('plugin.cron'))
    .map((schedule) => schedule.key)
    .filter((key) => key.startsWith('visits/'));

/** `visits`, kept for Pat at Acme, and what tests do to it. `useTestDatabase()` comes first. */
export const useManagedPlugin = () => {
  const t = useWorkspaces();
  const plans = usePlanSource();
  const kept = extensionTools.plugins;
  const notFound = { code: 'PLUGIN_NOT_FOUND' };

  /** Pat, at Acme and Globex, with the account the plugin is listed for. */
  const developer = async () => {
    const browser = await t.patEverywhere();
    const accountId = await accountAt(t.ids.acme, t.ids.patAcme);

    return { browser, accountId, acme: browser.inOrg(t.ids.acme) };
  };

  const put = (accountId: string, change: Partial<ManagedPlugin> = {}) =>
    kept.put({
      name: 'visits',
      publisher: KEEPER,
      secretHash: sha256(SECRET),
      manifest: MANIFEST,
      audience: [{ orgId: t.ids.acme, accountId }],
      disabled: false,
      ...change,
    });

  const tokenFor = async (org?: string, secret = SECRET) => {
    const { access_token } = await t.server.client().plugins.token({
      grant_type: 'client_credentials',
      client_id: 'visits',
      client_secret: secret,
      org,
    });

    return t.server.client(access_token);
  };

  const installation = async (orgId = t.ids.acme) => {
    const [row] = await adminDb()
      .select()
      .from(pluginInstallations)
      .where(and(eq(pluginInstallations.plugin, 'visits'), eq(pluginInstallations.orgId, orgId)));

    return row;
  };

  beforeEach(() => useExtensions([]));

  afterEach(async () => {
    await kept.remove(KEEPER, 'visits');
  });

  return { t, kept, plans, notFound, developer, put, tokenFor, installation };
};
