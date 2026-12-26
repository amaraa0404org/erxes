// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { unmount } from '~/modules/settings/__tests__/settingsHarness';
import {
  button,
  click,
  INSTALLED,
  menu,
  open,
  plugin,
  reset,
  SALES,
  setUp,
  state,
  TASKS,
  text,
} from './storeHarness';

vi.mock('@module-federation/enhanced/runtime', () => ({
  registerRemotes: () => undefined,
  loadRemote: async (id: string) => (await import('./storeHarness')).BUILD[id] ?? null,
}));

vi.mock('~/modules/auth/session', async () => {
  const harness = await import('./storeHarness');

  return {
    useCan: () => () => harness.state.manages,
    useSession: () => ({ organization: { id: 'acme', name: 'Acme', country: 'MN' } }),
  };
});

beforeAll(setUp, 30_000);

beforeEach(reset);

afterEach(unmount);

describe('the plugins of a server', { timeout: 20_000 }, () => {
  it('opens a plugin to the member as soon as it is installed, without a reload', async () => {
    state.plugins = [TASKS];
    await open('Tasks');
    await vi.waitFor(() => expect(menu()).toBe(''));

    await click('Install');
    await vi.waitFor(() => expect(text()).toContain('Tasks is ready'));

    expect(menu()).toBe('tasks.view');
    expect(state.calls).toEqual(['install tasks']);
    expect(button('Uninstall')).toBeDefined();
  });

  it('says how to start with a plugin, and leaves a private one to its own words', async () => {
    state.plugins = [
      plugin('sales', 'Sales'),
      plugin('shipping', 'Cargo'),
      plugin('tms', 'Rides', { publisher: 'dev' }),
    ];
    await open();

    expect(text()).toContain('Sales for teams Start by creating a pipeline');
    expect(text()).toContain('Cargo for teams Start by registering a shipment');
    expect(text()).toContain('Rides for teams');
    expect(text()).not.toContain('Start by creating a tour');
  });

  it("reads in the member's language, the plugin's own translation first", async () => {
    const { i18n } = await import('~/i18n');

    state.plugins = [
      plugin('sales', 'Sales'),
      plugin('cargo', 'Cargo', {
        manifest: { translations: { mn: { 'Cargo for teams': 'Ачаа тээвэр' } } },
      }),
    ];
    i18n.addResourceBundle('mn', 'cargo', { 'Cargo for teams': 'Ачаа тээвэр' });
    await i18n.changeLanguage('mn');

    try {
      await open();
      expect(text()).toContain('Хэлцэл, борлуулалтын шат дамжлага');
      expect(text()).not.toContain('Sales for teams');
      expect(text()).toContain('Ачаа тээвэр Эхлэхдээ');
    } finally {
      await i18n.changeLanguage('en');
    }
  });

  it('names the sites a plugin sends data to, and installs with the access it showed', async () => {
    state.plugins = [
      plugin('visits', 'Visits', { publisher: 'dev', requestedSites: ['api.example.com'] }),
    ];
    await open('Visits');
    expect(text()).toContain('Sends data to api.example.com');

    await click('Install');
    await vi.waitFor(() => expect(text()).toContain('Visits is ready'));
    expect(state.sent).toEqual({ scopes: ['customers:read'], sites: ['api.example.com'] });
  });

  it('marks a site a new version adds, and approves it', async () => {
    state.plugins = [
      plugin('visits', 'Visits', {
        publisher: 'dev',
        installation: { ...INSTALLED, grantedScopes: ['customers:read'], grantedSites: ['a.mn'] },
        requestedSites: ['a.mn', 'b.mn'],
        needsApproval: true,
      }),
    ];
    await open('Visits');
    expect(text()).toContain('Sends data to b.mn (new, needs approval)');
    expect(text()).not.toContain('a.mn (new');

    await click('Approve access');
    await vi.waitFor(() => expect(text()).not.toContain('needs approval'));
    expect(state.sent).toEqual({ scopes: ['customers:read'], sites: ['a.mn', 'b.mn'] });
  });

  it('shows one that is found only by its link to whoever has it', async () => {
    state.linked = plugin('visits', 'Visits', { publisher: 'dev', byLink: true });
    await open();
    expect(text()).not.toContain('Visits');
    unmount();

    await open('Visits', '?plugin=visits');
    expect(text()).toContain('Sales');
  });

  it('says why a change failed and leaves the plugin as it was', async () => {
    state.plugins = [TASKS];
    state.refuses = true;
    await open('Tasks');
    await click('Install');

    await vi.waitFor(() => expect(text()).toContain('Could not change the plugin'));
    expect(text()).toContain('Only owners may');
    expect(button('Install')).toBeDefined();
  });

  it('marks what a new version asks for, and approves it', async () => {
    state.plugins = [SALES];
    await open();
    expect(text()).toContain(
      'Give, spend and reverse loyalty points, and set tiers (new, needs approval)',
    );

    await click('Approve access');
    await vi.waitFor(() => expect(text()).not.toContain('needs approval'));
    expect(state.calls).toEqual(['install sales']);
  });

  it('shows one that is stopped where it is installed, to remove and nothing else', async () => {
    state.plugins = [
      plugin('visits', 'Visits', {
        publisher: 'dev',
        installation: SALES.installation,
        stopped: true,
      }),
    ];
    await open('Visits');

    expect(text()).toContain('Stopped');
    expect(button('Uninstall')).toBeDefined();
    expect(button('Install')).toBeUndefined();
    expect(button('Approve access')).toBeUndefined();
  });

  it('uninstalls only after a confirmation', async () => {
    state.plugins = [SALES];
    await open();
    await click('Uninstall');
    await vi.waitFor(() => expect(text()).toContain('Uninstall Sales?'));

    await click('Cancel');
    await vi.waitFor(() => expect(text()).not.toContain('Uninstall Sales?'));
    expect(state.calls).toEqual([]);

    await click('Uninstall');
    await vi.waitFor(() => expect(text()).toContain('Uninstall Sales?'));
    await click('Uninstall');
    await vi.waitFor(() => expect(state.calls).toEqual(['uninstall sales']));
  });

  it('leaves changes to those who manage plugins', async () => {
    state.manages = false;
    await open();

    expect(text()).toContain('Tasks');
    expect(button('Install')).toBeUndefined();
    expect(button('Uninstall')).toBeUndefined();
  });

  it('gives the page to the extension that draws one, with the plugins and what it may do', async () => {
    state.draws = true;
    await open('Tasks costs');
    await vi.waitFor(() => expect(text()).toContain('Tasks costs 19'));
    await vi.waitFor(() => expect(text()).toContain('Offer of tasks to Acme'));
    expect(button('Install')).toBeUndefined();

    await click('Get Tasks');
    await vi.waitFor(() => expect(text()).toContain('Tasks is ready'));
    expect(menu()).toBe('sales.view tasks.view');
  });
});
