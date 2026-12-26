// @vitest-environment happy-dom
import { orpc } from '@erxes/core-contract/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EVERY_PLUGIN, usePlugins } from '../usePlugins';

// As the runtime does, it loads only what was registered.
vi.mock('@module-federation/enhanced/runtime', () => {
  const known = new Set<string>();

  return {
    registerRemotes: (remotes: { name: string }[]) => {
      for (const { name } of remotes) known.add(name);
    },
    loadRemote: async (id: string) => {
      const [name = ''] = id.split('/');

      if (!known.has(name)) throw new Error('Failed to locate remote. #RUNTIME-004');

      return { CONFIG: { name, path: name } };
    },
  };
});

const installed = (name: string) => ({
  name,
  requestedScopes: [],
  requestedSites: [],
  needsApproval: false,
  stopped: false,
  byLink: false,
  installation: {
    status: 'active',
    statusReason: null,
    installedAt: '2026-12-26T00:00:00.000Z',
    grantedScopes: [],
    grantedSites: [],
  },
  manifest: {
    title: name,
    version: '1.0.0',
    ui: { remote: name, entry: `/${name}/remoteEntry.js` },
  },
});

const plugins = [installed('sales')];

let root: Root | undefined;

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', async () => Response.json({ data: plugins }));
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
});

const Apps = () =>
  createElement(
    'p',
    null,
    usePlugins(EVERY_PLUGIN)
      .plugins.map(({ config }) => config.name)
      .join(','),
  );

describe('a plugin installed while the app is open', () => {
  it('loads beside the ones the app opened with', async () => {
    const container = document.createElement('div');
    const client = new QueryClient();

    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root?.render(createElement(QueryClientProvider, { client }, createElement(Apps))),
    );
    await vi.waitFor(() => expect(container.textContent).toBe('sales'));

    plugins.push(installed('frontline'));
    await act(() => client.invalidateQueries({ queryKey: orpc.plugins.list.key() }));

    await vi.waitFor(() => expect(container.textContent).toBe('sales,frontline'));
  });
});
