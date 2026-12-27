import type { Plugin, SubscriptionInfo } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import type { ExtensionProps } from '@erxes/extension';
import { useQuery } from '@tanstack/react-query';
import { act, type ComponentType, createElement } from 'react';
import { expect, vi } from 'vite-plus/test';
import { mount } from '~/modules/settings/__tests__/settingsHarness';

export const INSTALLED = {
  status: 'active' as const,
  statusReason: null,
  grantedSites: [] as string[],
  installedAt: '2026-11-01T00:00:00.000Z',
} satisfies Partial<Plugin['installation']>;

export const plugin = (
  name: string,
  title: string,
  more: Partial<Omit<Plugin, 'manifest'>> & { manifest?: Partial<Plugin['manifest']> } = {},
): Plugin => ({
  name,
  publisher: null,
  requestedScopes: ['customers:read'],
  requestedSites: [],
  byLink: false,
  needsApproval: false,
  stopped: false,
  installation: null,
  ...more,
  manifest: { title, version: '1.0.0', description: `${title} for teams`, ...more.manifest },
});

export const SALES = plugin('sales', 'Sales', {
  installation: { ...INSTALLED, grantedScopes: ['loyalty:read'] },
  requestedScopes: ['loyalty:read', 'loyalty:write'],
  needsApproval: true,
});

export const TASKS = plugin('tasks', 'Tasks');

const NO_PLANS: SubscriptionInfo = {
  saas: false,
  owners: [],
  pluginsManaged: false,
  aiManaged: false,
  aiLocked: false,
  organizationStatus: 'active',
  closedReason: null,
  plugins: [],
  checkedAt: null,
};

const module = (name: string) => ({
  extension: 'shop',
  manifestUrl: 'https://shop.test/mf-manifest.json',
  remote: 'shop_ui',
  module: `./${name}`,
});

const fresh = () => ({
  plugins: [SALES, TASKS] as Plugin[],
  /** One that is in no list. */
  linked: null as Plugin | null,
  plan: NO_PLANS,
  /** An extension draws the page. */
  draws: false,
  refuses: false,
  manages: true,
  calls: [] as string[],
  /** What the last change was sent with. */
  sent: null as unknown,
});

export const state = fresh();

export const reset = () => Object.assign(state, fresh());

/** The page an extension draws: what each plugin costs, and a button to install it. */
const Shop = ({ store }: ExtensionProps) =>
  createElement(
    'ul',
    null,
    store?.plugins.map(({ name, title, price }) =>
      createElement(
        'li',
        { key: name },
        `${title} costs ${price?.amount ?? 'nothing'}`,
        createElement(
          'button',
          { type: 'button', onClick: () => store.install(name) },
          `Get ${title}`,
        ),
        store.show('plugin', name),
      ),
    ),
  );

const Offer = ({ plugin: name, workspace }: ExtensionProps) =>
  createElement('p', null, `Offer of ${name} to ${workspace?.name}`);

/** What the extension's web build exposes. */
export const BUILD: Record<string, { default: ComponentType<ExtensionProps> }> = {
  'shop_ui/Store': { default: Shop },
  'shop_ui/Offer': { default: Offer },
};

/** What the member may do, which the installed plugins add to. */
const permissions = () =>
  state.plugins.flatMap(({ name, installation }) =>
    installation?.status === 'active' ? [`${name}.view`] : [],
  );

/** The app around the page, which shows a plugin's menu by the session's permissions. */
const App = () => {
  const session = useQuery(orpc.auth.me.queryOptions());

  return createElement('nav', null, session.data?.permissions.join(' '));
};

export const menu = () => document.querySelector('nav')?.textContent;

const change = (path: string) => {
  const [, name, action] = /^\/core\/v1\/plugins\/([^/]+)\/(\w+)$/.exec(path) ?? [];
  const found = state.plugins.find((item) => item.name === name);

  if (!found || !action) return null;

  state.calls.push(`${action} ${name}`);

  if (state.refuses) {
    return Response.json(
      { defined: true, code: 'FORBIDDEN', status: 403, message: 'Only owners may' },
      { status: 403 },
    );
  }

  const next: Plugin = {
    ...found,
    needsApproval: false,
    installation: {
      ...INSTALLED,
      status: action === 'install' ? 'active' : 'disabled',
      grantedScopes: found.requestedScopes,
      grantedSites: found.requestedSites,
    },
  };

  state.plugins = state.plugins.map((item) => (item === found ? next : item));

  return Response.json(next);
};

export const setUp = async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/core/v1/plugins') return Response.json({ data: state.plugins });

    if (state.linked && pathname === `/core/v1/plugins/${state.linked.name}`)
      return Response.json(state.linked);

    if (pathname === '/core/v1/auth/me') return Response.json({ permissions: permissions() });

    if (pathname === '/core/v1/plan') return Response.json(state.plan);

    if (pathname === '/core/v1/extensions/slots') {
      return Response.json({
        store: state.draws ? module('Store') : null,
        marketplace: [],
        plugin: state.draws ? [module('Offer')] : [],
        billing: null,
        credits: null,
      });
    }

    if (pathname === '/core/v1/extensions/prices') {
      return Response.json({ data: [{ code: 'tasks', amount: 19, currency: 'USD' }] });
    }

    state.sent = request.body ? await request.clone().json() : null;

    return change(pathname) ?? Response.json({ code: 'NOT_FOUND' }, { status: 404 });
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await import('../PluginStorePage');
};

/** The page, once `shown` is on it. */
export const open = async (shown = 'Sales', search = '') => {
  const { PluginStorePage } = await import('../PluginStorePage');
  const { Toaster } = await import('erxes-ui');

  return mount(`/marketplace${search}`, shown, [
    createElement(App, { key: 'app' }),
    createElement(PluginStorePage, { key: 'page' }),
    createElement(Toaster, { key: 'toasts' }),
  ]);
};

export const text = () => document.body.textContent;

export const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a, [role="tab"]')].findLast(
    (element) => element.textContent.trim() === label,
  );

export const click = async (label: string) => {
  await vi.waitFor(() => expect(button(label)).toBeDefined());
  await act(async () => {
    const target = button(label);

    target?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    target?.click();
  });
};
