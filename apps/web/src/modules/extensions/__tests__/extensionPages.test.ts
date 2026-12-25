// @vitest-environment happy-dom

import type { ExtensionProps } from '@erxes/extension';
import { act, createElement, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, unmount } from '~/modules/settings/__tests__/settingsHarness';
import { ServerPage } from '../ServerPage';
import { BillingPage } from '~/modules/settings/billing/BillingPage';

const module = (path: string) => ({
  extension: 'tenants',
  manifestUrl: 'https://tenants.test/mf-manifest.json',
  remote: 'tenants_ui',
  module: path,
});

/** What an extension draws: who it draws for, what its own address answers, and a plan change. */
const Drawn = ({ workspace, language, fetch, planChanged }: ExtensionProps) => {
  const [answer, setAnswer] = useState('');

  return createElement(
    'button',
    {
      type: 'button',
      onClick: () => {
        void fetch('/usage')
          .then((response) => response.text())
          .then(setAnswer);
        planChanged();
      },
    },
    `${workspace?.name ?? 'the whole server'} in ${language} ${answer}`,
  );
};

const served = vi.hoisted(() => ({
  fails: false,
  bills: true,
  module: './Billing',
  calls: [] as string[],
}));

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async () => {
    if (served.fails) throw new Error('The build is offline');

    return { default: Drawn };
  },
}));

vi.mock('~/modules/auth/session', () => ({
  useCan: () => () => true,
  useSession: () => ({ organization: { id: 'acme', name: 'Acme' } }),
}));

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: Request | string) => {
    const { pathname } = new URL(typeof input === 'string' ? input : input.url, location.origin);

    served.calls.push(pathname);

    if (pathname === '/core/v1/extensions/slots') {
      return Response.json({
        store: null,
        marketplace: [],
        plugin: [],
        billing: served.bills ? module(served.module) : null,
      });
    }

    return pathname === '/core/v1/x/tenants/usage'
      ? new Response('3 workspaces')
      : Response.json({}, { status: 404 });
  });
});

beforeEach(() => Object.assign(served, { fails: false, bills: true, calls: [] }));

afterEach(unmount);

const billing = (shown: string) =>
  mount(
    '/settings/billing',
    shown,
    createElement(
      Routes,
      null,
      createElement(Route, { path: '/settings/billing', element: createElement(BillingPage) }),
      createElement(Route, {
        path: '/settings/general',
        element: createElement('p', null, 'General'),
      }),
    ),
  );

const PAGES = [
  { ...module('./Console'), path: 'console', title: { en: 'Tenants', mn: 'Түрээслэгч' } },
];

const server = (path: string, shown: string) =>
  mount(
    path,
    shown,
    createElement(
      Routes,
      null,
      createElement(Route, {
        path: '/server/:extension/:page',
        element: createElement(ServerPage, { pages: PAGES }),
      }),
      createElement(Route, { path: '/profile', element: createElement('p', null, 'Profile') }),
    ),
  );

const press = async (container: Element, label: string) =>
  act(async () => {
    [...container.querySelectorAll('button')]
      .find((button) => button.textContent.includes(label))
      ?.click();
  });

describe('Settings › Billing', () => {
  it('draws the extension’s part for this workspace, calling only its own address', async () => {
    const container = await billing('Acme in en');

    await press(container, 'Acme in en');
    await vi.waitFor(() => expect(container.textContent).toContain('3 workspaces'));
    expect(served.calls).toContain('/core/v1/x/tenants/usage');
  });

  it('leads to General where nothing bills workspaces', async () => {
    served.bills = false;

    const container = await billing('General');

    expect(container.textContent).toBe('General');
  });

  it('offers another try when the extension’s build doesn’t load', async () => {
    served.fails = true;
    served.module = './NotYetLoaded';

    const container = await billing('The build is offline');

    served.fails = false;
    await press(container, 'Try again');
    await vi.waitFor(() => expect(container.textContent).toContain('Acme in en'));
  });
});

describe('an extension’s page about the whole server', () => {
  it('opens under its name, for no workspace', async () => {
    const container = await server('/server/tenants/console', 'the whole server in en');

    expect(container.textContent).toContain('Tenants');
  });

  it('sends someone who may not see it to their profile', async () => {
    const container = await server('/server/tenants/secrets', 'Profile');

    expect(container.textContent).toBe('Profile');
  });
});
