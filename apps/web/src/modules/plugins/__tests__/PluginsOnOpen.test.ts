// @vitest-environment happy-dom
import type { PluginOutline } from '@erxes/core-contract';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setPluginRuntime } from 'erxes-ui';
import { act, createElement, type FunctionComponent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { pluginApps } from '../pluginConfig';
import { AFTER_THE_PAGE, EVERY_PLUGIN, pluginsNamed, usePlugins } from '../usePlugins';
import { usePluginsAhead } from '../usePluginsAhead';

const asked: string[] = [];

/** The plugins core made a session for. */
const sessions: string[] = [];

const configs: Record<string, object> = {};

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async (id: string) => {
    const name = id.replace(/_ui\/config$/, '');

    asked.push(name);

    return { default: () => null, CONFIG: { name, path: name, ...configs[name] } };
  },
}));

const installed = (name: string, outline?: PluginOutline) => ({
  name,
  manifest: {
    title: name,
    version: '1',
    ui: { remote: `${name}_ui`, entry: `https://plugins.test/${name}.js`, outline },
  },
  installation: { status: 'active' },
});

const outline = (name: string, more?: Partial<PluginOutline>): PluginOutline => ({
  icon: 'box',
  apps: [{ name, path: name, icon: 'box' }],
  ...more,
});

let registry: ReturnType<typeof installed>[] = [];
let root: Root | undefined;

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', async () => Response.json({ data: registry }));
});

beforeEach(() => {
  asked.length = 0;
  sessions.length = 0;
  setPluginRuntime({
    session: async (name) => {
      sessions.push(name);

      return { token: name, expiresAt: new Date(Date.now() + 300_000).toISOString(), apiUrl: null };
    },
    subscribe: () => () => undefined,
  });
  registry = [
    installed('sales', outline('sales')),
    installed('phone', outline('phone', { apps: [], everyPage: true })),
    installed('old'),
  ];
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';

  for (const name of Object.keys(configs)) delete configs[name];
});

const draw = async (Part: FunctionComponent) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);

  await act(async () =>
    root?.render(
      createElement(QueryClientProvider, { client: new QueryClient() }, createElement(Part)),
    ),
  );

  return container;
};

/** What a part of a page sees that asks for `toLoad`: each plugin's apps, then whether it waits. */
const see = async (toLoad?: Parameters<typeof usePlugins>[0]) => {
  const Part = () => {
    const { plugins, loading } = usePlugins(toLoad);

    const names = plugins.map(
      ({ config }) =>
        `${config.name}(${pluginApps(config)
          .map(({ path }) => path)
          .join()})`,
    );

    return createElement('p', null, `${names.join(' ')}${loading ? ' …' : ''}`);
  };

  return draw(Part);
};

/** A tab and a link that lead to `app`, a link to another site, and how many plugins are known. */
const openMenu = async (app: string) => {
  const container = await draw(() => {
    usePluginsAhead();

    return createElement(
      'nav',
      null,
      createElement('button', { type: 'button', 'data-leads-to': `/${app}/orders?view=1` }, 'tab'),
      createElement('a', { href: `/${app}/deals` }, 'link'),
      createElement('a', { href: `https://elsewhere.test/${app}` }, 'elsewhere'),
      createElement('output', null, usePlugins().plugins.length),
    );
  });

  await vi.waitFor(() =>
    expect(container.querySelector('output')?.textContent).toBe(String(registry.length - 1)),
  );

  return (part: string, event: string) =>
    act(() => {
      const element = container.querySelector<HTMLElement>(part);

      if (event === 'the focus') element?.focus();
      else element?.dispatchEvent(new Event(event, { bubbles: true }));
    });
};

const passes = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe('which plugins’ code loads', () => {
  it('none, for a part that needs their names and apps: their manifests tell those', async () => {
    const container = await see();

    // The old one's manifest doesn't tell, so whoever waits for all of them goes on waiting.
    await vi.waitFor(() => expect(container.textContent).toBe('sales(sales) phone() …'));
    expect(asked).toEqual([]);
  });

  it('only the one whose page is open', async () => {
    const container = await see({ at: '/sales/orders' });

    await vi.waitFor(() => expect(asked).toEqual(['sales']));
    expect(container.textContent).toContain('sales(sales)');
  });

  it('for an address no manifest tells about, the one of that name, else those that don’t tell', async () => {
    registry.push(installed('older'));

    const container = await see({ at: '/old/orders' });

    await vi.waitFor(() => expect(container.textContent).toBe('sales(sales) phone() old(old) …'));
    expect(asked).toEqual(['old']);

    act(() => root?.unmount());
    asked.length = 0;
    await see({ at: '/elsewhere' });
    await vi.waitFor(() => expect(asked).toEqual(['old', 'older']));
  });

  it('after the page: those with something on every page, and those that don’t tell', async () => {
    await see(AFTER_THE_PAGE);
    await vi.waitFor(() => expect(asked).toEqual(['phone', 'old']));
  });

  it.each([
    ['orders', 'button', 'pointerover'],
    ['stock', 'a', 'pointerover'],
    ['tours', 'a', 'the focus'],
    ['rooms', 'button', 'pointerdown'],
  ])('%s, when a %s leads there, with its session, on %s', async (app, part, event) => {
    registry.push(installed(app, outline(app)));

    const on = await openMenu(app);

    expect([...asked, ...sessions]).toEqual([]);
    on(part, event);
    await vi.waitFor(() => expect(asked).toEqual([`${app}_ui/${app}`, app]));
    expect(sessions).toEqual([app]);

    // Its code and session are there: coming back asks for neither.
    on('output', 'pointerover');
    on(part, 'pointerover');
    on(part, 'pointerdown');
    await passes(100);
    expect(asked).toHaveLength(2);
    expect(sessions).toEqual([app]);
  });

  it('none, for a pointer that passes over the menu or a link to another site', async () => {
    const on = await openMenu('sales');

    on('button', 'pointerover');
    on('output', 'pointerover');
    on('a[href^=https]', 'pointerover');
    on('a[href^=https]', 'pointerdown');
    // As a menu does to its first item when it opens under the pointer: no keyboard's focus.
    on('button', 'focusin');
    await passes(100);
    expect([...asked, ...sessions]).toEqual([]);
  });

  it('none of a stranger’s plugin, whose screens run in a closed frame', async () => {
    const stranger = {
      ...installed('stranger'),
      publisher: { id: 'someone', name: 'Someone' },
      manifest: {
        ...installed('stranger').manifest,
        frame: { pages: [{ name: 'home', path: 'home', icon: 'box' }] },
      },
    };

    registry.push(stranger);

    const on = await openMenu('stranger');

    on('a', 'pointerdown');
    await passes(100);
    expect([...asked, ...sessions]).toEqual([]);
  });

  it('the one a record is of, and every one where all of them may add something', async () => {
    await see(pluginsNamed(['sales']));
    await vi.waitFor(() => expect(asked).toEqual(['sales']));
    act(() => root?.unmount());

    asked.length = 0;
    await see(EVERY_PLUGIN);
    await vi.waitFor(() => expect(asked).toEqual(['sales', 'phone', 'old']));
  });
});

describe('a plugin whose code and manifest differ', () => {
  it('is hidden once its code refuses the member', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    configs['sales'] = { checkAccess: async () => false };

    const container = await see(pluginsNamed(['sales']));

    await vi.waitFor(() => expect(container.textContent).toBe('phone() …'));
  });

  it('says so in the console, for its author', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    configs['sales'] = { path: 'deals' };
    await see(pluginsNamed(['sales']));

    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        '[plugins] sales_ui: ui.outline.apps in its manifest is "sales at sales", its CONFIG has "sales at deals"',
      ),
    );
  });
});
