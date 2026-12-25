import type { Plugin, SubscriptionInfo } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import type { ExtensionProps } from '@erxes/extension';
import { useQuery } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { expect, vi } from 'vite-plus/test';
import { mount } from '~/modules/settings/__tests__/settingsHarness';

const INSTALLED = {
  status: 'active',
  statusReason: null,
  installedAt: '2026-11-01T00:00:00.000Z',
} as const;

export const plugin = (
  name: string,
  title: string,
  more: Partial<Omit<Plugin, 'manifest'>> & { manifest?: Partial<Plugin['manifest']> } = {},
): Plugin => ({
  name,
  requestedScopes: ['customers:read'],
  needsApproval: false,
  installation: null,
  ...more,
  manifest: { title, version: '1.0.0', description: `${title} for teams`, ...more.manifest },
});

/** Installed with loyalty:read, and asking for loyalty:write in a newer version. */
export const SALES = plugin('sales', 'Sales', {
  installation: { ...INSTALLED, grantedScopes: ['loyalty:read'] },
  requestedScopes: ['loyalty:read', 'loyalty:write'],
  needsApproval: true,
});

export const TASKS = plugin('tasks', 'Tasks');

/** Its one installed copy, all granted. */
export const DESK = plugin('desk', 'Desk', {
  installation: { ...INSTALLED, grantedScopes: ['customers:read'] },
});

const NO_PLANS: SubscriptionInfo = {
  saas: false,
  pluginsManaged: false,
  aiManaged: false,
  aiLocked: false,
  organizationStatus: 'active',
  plugins: [],
  checkedAt: null,
};

export const planned = (plugins: Partial<SubscriptionInfo['plugins'][number]>[]) => ({
  ...NO_PLANS,
  saas: true,
  pluginsManaged: true,
  plugins: plugins.map((line) => ({
    code: 'sales',
    title: 'Sales',
    tier: null,
    status: 'active' as const,
    access: 'full' as const,
    readOnlyUntil: null,
    installed: true,
    ...line,
  })),
});

const SHOP = {
  extension: 'billing',
  manifestUrl: 'https://billing.test/mf-manifest.json',
  remote: 'billing_ui',
  module: './Plans',
};

const fresh = () => ({
  plugins: [SALES, TASKS] as Plugin[],
  plan: NO_PLANS,
  /** An extension sells plans here. */
  sells: false,
  shop: SHOP,
  prices: [{ code: 'tasks', amount: 19, currency: 'USD' }],
  refuses: false,
  manages: true,
  calls: [] as string[],
});

export const state = fresh();

export const reset = () => Object.assign(state, fresh());

/** What the extension that sells plugins draws, above them and in the sheet of one. */
export const Shop = ({ plugin: wanted, workspace }: ExtensionProps) =>
  createElement('p', null, `Plans of ${workspace?.name}, for ${wanted ?? 'any plugin'}`);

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

    if (pathname === '/core/v1/auth/me') return Response.json({ permissions: permissions() });

    if (pathname === '/core/v1/plan') return Response.json(state.plan);

    if (pathname === '/core/v1/extensions/slots') {
      return Response.json({
        marketplace: state.sells ? [state.shop] : [],
        plugin: state.sells ? [state.shop] : [],
        billing: null,
      });
    }

    if (pathname === '/core/v1/extensions/prices') return Response.json({ data: state.prices });

    return change(pathname) ?? Response.json({ code: 'NOT_FOUND' }, { status: 404 });
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await import('../MarketplacePage');
};

/** The Marketplace at `query`, once `shown` is on it. */
export const open = async (query = '', shown = 'Sales') => {
  const { MarketplacePage } = await import('../MarketplacePage');
  const { Toaster } = await import('erxes-ui');

  return mount(`/marketplace${query}`, shown, [
    createElement(App, { key: 'app' }),
    createElement(MarketplacePage, { key: 'page' }),
    createElement(Toaster, { key: 'toasts' }),
  ]);
};

export const text = () => document.body.textContent;

export const sheet = () => document.querySelector('[role="dialog"]');

export const cards = () =>
  [...document.querySelectorAll('ul > li > button .truncate')].map((title) => title.textContent);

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

/** Opens a plugin's card. */
export const openCard = async (title: string) => {
  await act(async () => {
    [...document.querySelectorAll<HTMLElement>('ul > li > button')]
      .find((card) => card.querySelector('.truncate')?.textContent === title)
      ?.click();
  });
  await vi.waitFor(() => expect(sheet()?.textContent).toContain(title));
};
