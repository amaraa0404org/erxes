// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { paths } from '~/lib/paths';
import { openTab } from '../components/settingsMenu';
import {
  links,
  listing,
  member,
  pageTab,
  pageTabs,
  renderSettings,
  resetSettings,
  setUpSettings,
  unmount,
} from './settingsHarness';

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async (id: string) => ({
    CONFIG: (await import('./settingsHarness')).CONFIGS[id],
  }),
}));

vi.mock('~/modules/auth/session', async () => {
  const harness = await import('./settingsHarness');

  return {
    useCan: () => (action: string) => harness.member.can(action),
    useSession: () => ({ organization: { country: 'MN', currency: 'MNT' } }),
  };
});

beforeAll(setUpSettings);

beforeEach(resetSettings);

afterEach(unmount);

/** The menu, a list of links for each group. */
const menu = (container: Element) =>
  [...container.querySelectorAll('[data-sidebar="group"]')].map((group) =>
    links(group).map(([name]) => name),
  );

const tabs = (container: Element) => pageTabs(container).map((link) => link.textContent);

const only =
  (...actions: string[]) =>
  (action: string) =>
    actions.includes(action);

describe('the settings menu', () => {
  it('links what belongs together once', async () => {
    member.can = () => true;

    const container = await renderSettings('/settings/exchange-rates');

    expect(menu(container)).toEqual([
      ['Profile'],
      ['General', 'Team', 'Payments', 'Marketplace'],
      ['Integrations', 'Email', 'Portals'],
      ['AI', 'Data model', 'Developer', 'Audit log', 'Recycle bin'],
      ['Pms', 'Tms'],
    ]);
    expect(tabs(container)).toEqual([
      'Gateways',
      'Invoices',
      'Exchange rates',
      'Loyalty programmes',
    ]);
    expect(pageTab(container, 'Exchange rates')?.getAttribute('aria-current')).toBe('page');
    expect(
      container.querySelector('[data-sidebar="group"] [aria-current="page"]')?.textContent,
    ).toBe('Payments');
  });

  it('leads a member with few permissions to the first tab they may open', async () => {
    member.can = only('loyalty.view');

    const container = await renderSettings('/settings/loyalty-programs');

    expect(menu(container).slice(0, -1)).toEqual([
      ['Profile'],
      ['General', 'Team', 'Payments', 'Marketplace'],
      ['Developer'],
    ]);
    expect(links(container)).toEqual(
      expect.arrayContaining([
        ['Team', '/settings/roles'],
        ['Payments', '/settings/exchange-rates'],
        ['Developer', '/settings/api-keys'],
      ]),
    );
    expect(tabs(container)).toEqual(['Exchange rates', 'Loyalty programmes']);
  });

  it('has no Loyalty tab without loyalty.view', async () => {
    member.can = (action) => action !== 'loyalty.view';

    const container = await renderSettings('/settings/exchange-rates');

    expect(tabs(container)).toEqual(['Gateways', 'Invoices', 'Exchange rates']);
  });
});

describe('the open tab', () => {
  const EMAIL = [
    { name: 'Overview', to: paths.settings.email },
    { name: 'Limits', to: paths.settings.emailTab('limits') },
  ];

  const PAYMENTS = [
    { name: 'Gateways', to: paths.settings.payments },
    { name: 'Invoices', to: paths.settings.invoices },
  ];

  it.each([
    [EMAIL, '/settings/email', '', 'Overview'],
    [EMAIL, '/settings/email', '?tab=limits', 'Limits'],
    [EMAIL, '/settings/email', '?tab=gone', 'Overview'],
    [PAYMENTS, '/settings/payments', '', 'Gateways'],
    [PAYMENTS, '/settings/payments/invoices', '', 'Invoices'],
    [PAYMENTS, '/settings/roles', '', undefined],
  ])('goes by the address %#', (of, pathname, search, name) => {
    expect(openTab(of, { pathname, search })?.name).toBe(name);
  });
});

describe('addresses pages had before', () => {
  beforeEach(() => {
    member.can = () => true;
    listing.qpay = true;
    listing.ebarimt = true;
  });

  it.each([
    ['/settings/integrations/qpay', '/settings/payments/gateways/qpay'],
    ['/settings/integrations/qpay?tab=setup', '/settings/payments/gateways/qpay?tab=setup'],
    ['/settings/payments/gateways/ebarimt', '/settings/integrations/ebarimt'],
    ['/settings/integrations/ebarimt?tab=activity', '/settings/payments/receipts'],
  ])('%s opens %s', async (from, to) => {
    await renderSettings(from);
    await vi.waitFor(() => expect(`${window.location.pathname}${window.location.search}`).toBe(to));
  });

  it('keeps eBarimt’s page open for its activity before it is set up', async () => {
    listing.ebarimt = false;

    const container = await renderSettings('/settings/integrations/ebarimt?tab=activity', 'Set up');

    expect(window.location.pathname).toBe('/settings/integrations/ebarimt');
    expect(container.querySelector('h1')?.textContent).toBe('eBarimt');
  });

  it('opens the deactivated members as a filter of the members', async () => {
    await renderSettings('/settings/team-members?deactivated=true');
    await vi.waitFor(() =>
      expect(new URLSearchParams(window.location.search).get('advanced')).toContain('"disabled"'),
    );
    expect(window.location.search).not.toContain('deactivated');
  });
});
