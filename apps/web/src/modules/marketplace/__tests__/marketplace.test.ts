// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { unmount } from '~/modules/settings/__tests__/settingsHarness';
import {
  button,
  cards,
  click,
  DESK,
  open,
  openCard,
  planned,
  plugin,
  reset,
  SALES,
  setUp,
  sheet,
  state,
  TASKS,
  text,
} from './marketplaceHarness';

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async (id: string) =>
    id === 'billing_ui/Plans' ? { default: (await import('./marketplaceHarness')).Shop } : null,
}));

vi.mock('~/modules/auth/session', async () => {
  const harness = await import('./marketplaceHarness');

  return {
    useCan: () => () => harness.state.manages,
    useSession: () => ({ organization: { id: 'acme', name: 'Acme', country: 'MN' } }),
  };
});

beforeAll(setUp, 30_000);

beforeEach(reset);

afterEach(async () => {
  unmount();
  await (await import('~/i18n')).i18n.changeLanguage('en');
});

describe('the Marketplace', { timeout: 20_000 }, () => {
  it('lists every plugin, those made for this country before those made for others', async () => {
    state.plugins = [
      plugin('vat', 'Vietnam receipts', { manifest: { countries: ['VN'] } }),
      plugin('ebarimt', 'Receipts', { manifest: { countries: ['MN'] } }),
      TASKS,
    ];
    await open('', 'Tasks');

    expect(cards()).toEqual(['Receipts', 'Tasks', 'Vietnam receipts']);
    expect(text()).toContain('Made for Vietnam');
    expect(text()).not.toContain('Made for Mongolia');
  });

  it('narrows to what is installed, and to a search', async () => {
    await open();
    expect(cards()).toEqual(['Sales', 'Tasks']);

    await click('Installed1');
    expect(cards()).toEqual(['Sales']);

    unmount();
    await open('?q=task', 'Tasks');
    expect(cards()).toEqual(['Tasks']);

    unmount();
    await open('?q=nothing', 'No plugins found');
    expect(cards()).toEqual([]);
  });

  it('says where plugins come from on a server without any', async () => {
    state.plugins = [];
    await open('', 'No plugins yet');

    expect(text()).toContain('once whoever runs this server connects them');
    expect(document.querySelector('input[type="search"]')).toBeNull();
  });

  it('installs a plugin after saying what it may do', async () => {
    await open();
    await openCard('Tasks');

    expect(sheet()?.textContent).toContain('What it will be able to do');
    expect(sheet()?.textContent).toContain('Read and search customers and companies');

    await click('Install');
    await vi.waitFor(() => expect(text()).toContain('Tasks is ready'));
    expect(state.calls).toEqual(['install tasks']);
    expect(button('Install')).toBeUndefined();
    expect(button('Uninstall')).toBeDefined();
  });

  it('says why a change failed and leaves the plugin as it was', async () => {
    state.refuses = true;
    await open();
    await openCard('Tasks');
    await click('Install');

    await vi.waitFor(() => expect(text()).toContain('Could not change the plugin'));
    expect(text()).toContain('Only owners may');
    expect(button('Install')).toBeDefined();
  });

  it('marks what a new version asks for, and approves it', async () => {
    await open('?plugin=sales');

    expect(sheet()?.textContent).toContain('Asks for more access');
    expect(sheet()?.textContent).toContain(
      'Read loyalty programmes and customers’ and companies’ points',
    );
    expect(sheet()?.textContent).toContain(
      'Give, spend and reverse loyalty points, and set tiers (new, needs approval)',
    );

    await click('Approve access');
    await vi.waitFor(() => expect(sheet()?.textContent).not.toContain('needs approval'));
    expect(state.calls).toEqual(['install sales']);
  });

  it('uninstalls only after a confirmation', async () => {
    state.plugins = [DESK];
    await open('?plugin=desk', 'Desk');
    await click('Uninstall');

    await vi.waitFor(() => expect(text()).toContain('Uninstall Desk?'));
    expect(state.calls).toEqual([]);

    await click('Cancel');
    await vi.waitFor(() => expect(text()).not.toContain('Uninstall Desk?'));
    expect(state.calls).toEqual([]);

    await click('Uninstall');
    await vi.waitFor(() => expect(text()).toContain('Uninstall Desk?'));
    await click('Uninstall');
    await vi.waitFor(() => expect(state.calls).toEqual(['uninstall desk']));
    await vi.waitFor(() => expect(button('Install')).toBeDefined());
  });

  it('shows a member who may not manage plugins whom to ask', async () => {
    state.manages = false;
    await open('?plugin=tasks');

    expect(sheet()?.textContent).toContain('Ask an owner of the workspace to add it.');
    expect(button('Install')).toBeUndefined();
  });

  it('offers no change where the server installs its plugins itself', async () => {
    state.plan = { ...state.plan, pluginsManaged: true };
    await open('?plugin=sales');

    expect(button('Uninstall')).toBeUndefined();
    expect(button('Approve access')).toBeUndefined();
  });

  it('speaks Mongolian', async () => {
    await (await import('~/i18n')).i18n.changeLanguage('mn');
    await open('?plugin=sales');

    expect(sheet()?.textContent).toContain(
      'Лоялти хөтөлбөр, харилцагч болон байгууллагын оноог харах',
    );
    expect(sheet()?.textContent).toContain('Лоялти оноо олгох, зарцуулах, буцаах');
  });
});

describe('the Marketplace where an extension sells plans', { timeout: 20_000 }, () => {
  beforeEach(() => {
    state.sells = true;
    state.plan = planned([{ code: 'desk', title: 'Desk', tier: 'plus' }]);
    state.plugins = [DESK, TASKS];
  });

  it('draws the plans above the plugins, and marks those outside the plan', async () => {
    await open('', 'Plans of Acme, for any plugin');

    await vi.waitFor(() => expect(cards()).toEqual(['Desk', 'Tasks']));
    expect(text()).toContain('Not in your plan');
  });

  it('leads from a plugin outside the plan to its price, with nothing to install', async () => {
    await open('?plugin=tasks', 'Tasks');
    await vi.waitFor(() => expect(button('See plans')).toBeDefined());

    expect(sheet()?.textContent).toContain('It isn’t in this workspace’s plan.');
    expect(button('Install')).toBeUndefined();

    await click('See plans');
    await vi.waitFor(() => expect(text()).toContain('Plans of Acme, for tasks'));
    await act(async () => undefined);
    expect(sheet()).toBeNull();
  });

  it('says until when a plugin that left the plan stays readable', async () => {
    state.plugins = [SALES];
    state.plan = planned([{ access: 'read_only', readOnlyUntil: '2026-12-31T04:00:00.000Z' }]);
    await open('?plugin=sales');

    await vi.waitFor(() => expect(sheet()?.textContent).toContain('Read-only'));
    expect(sheet()?.textContent).toMatch(/It left your plan: read-only until .*31/);
    expect(button('Approve access')).toBeUndefined();
  });

  it('keeps a plugin whose payment is being retried', async () => {
    state.plugins = [DESK];
    state.plan = planned([{ code: 'desk', status: 'past_due', access: 'warning' }]);
    await open('?plugin=desk', 'Desk');

    await vi.waitFor(() => expect(sheet()?.textContent).toContain('Payment retrying'));
    expect(sheet()?.textContent).toContain('It keeps working meanwhile.');
    expect(button('Uninstall')).toBeDefined();
  });

  it('keeps the plugins usable when the plans can’t load', async () => {
    state.shop = { ...state.shop, module: './Gone' };
    await open('', 'Desk');

    await vi.waitFor(() => expect(text()).toContain('billing_ui has no default export in ./Gone'));
    expect(button('Try again')).toBeDefined();
    expect(cards()).toEqual(['Desk', 'Tasks']);
  });
});
