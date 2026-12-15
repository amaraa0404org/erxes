import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const runtime = vi.hoisted(() => ({
  registerRemotes:
    vi.fn<(remotes: { name: string; entry: string }[], options: { force: boolean }) => void>(),
  loadRemote: vi.fn<(id: string) => Promise<unknown>>(),
}));

vi.mock('@module-federation/enhanced/runtime', () => runtime);

const ENTRY = 'http://127.0.0.1:3561/mf-manifest.json';
const BillingSettings = () => null;

describe('billing-ui remote', () => {
  beforeEach(() => {
    vi.resetModules();
    runtime.registerRemotes.mockReset();
    runtime.loadRemote.mockReset();
  });

  it('loads BillingSettings from billing_ui’s manifest, once', async () => {
    const { loadBillingSettings } = await import('../billingRemote');

    runtime.loadRemote.mockResolvedValue({ default: BillingSettings });

    await expect(loadBillingSettings(ENTRY)).resolves.toBe(BillingSettings);
    await expect(loadBillingSettings(ENTRY)).resolves.toBe(BillingSettings);

    expect(runtime.registerRemotes).toHaveBeenCalledWith([{ name: 'billing_ui', entry: ENTRY }], {
      force: false,
    });
    expect(runtime.loadRemote).toHaveBeenCalledTimes(1);
    expect(runtime.loadRemote).toHaveBeenCalledWith('billing_ui/BillingSettings');
  });

  it('tries again after a failed load', async () => {
    const { loadBillingSettings } = await import('../billingRemote');

    runtime.loadRemote.mockRejectedValueOnce(new Error('Failed to fetch mf-manifest.json'));
    runtime.loadRemote.mockResolvedValueOnce({ default: BillingSettings });

    await expect(loadBillingSettings(ENTRY)).rejects.toThrow('Failed to fetch');
    await expect(loadBillingSettings(ENTRY)).resolves.toBe(BillingSettings);
  });

  it('refuses a remote without a default component, and a server without billing-ui', async () => {
    const { loadBillingSettings } = await import('../billingRemote');

    runtime.loadRemote.mockResolvedValueOnce({ BillingSettings });

    await expect(loadBillingSettings(ENTRY)).rejects.toThrow('has no default export');
    await expect(loadBillingSettings('')).rejects.toThrow('PUBLIC_BILLING_UI_URL');
  });
});
