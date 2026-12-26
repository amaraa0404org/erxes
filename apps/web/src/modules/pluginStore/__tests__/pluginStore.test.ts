// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { unmount } from '~/modules/settings/__tests__/settingsHarness';
import {
  button,
  click,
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

  it('names the sites a plugin sends data to, and installs with the access it showed', async () => {
    state.plugins = [
      plugin('visits', 'Visits', { publisher: 'dev', manifest: { network: ['api.example.com'] } }),
    ];
    await open('Visits');
    expect(text()).toContain('Sends data to api.example.com');

    await click('Install');
    await vi.waitFor(() => expect(text()).toContain('Visits is ready'));
    expect(state.sent).toEqual({ scopes: ['customers:read'] });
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
