// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const runtime = vi.hoisted(() => ({
  registerRemotes:
    vi.fn<(remotes: { name: string; entry: string }[], options: { force: boolean }) => void>(),
  loadRemote: vi.fn<(id: string) => Promise<unknown>>(),
}));

vi.mock('@module-federation/enhanced/runtime', () => runtime);

const BILLING = {
  extension: 'billing',
  manifestUrl: 'https://billing.test/mf-manifest.json',
  remote: 'billing_ui',
  module: './Billing',
};

const Billing = () => null;

const Plans = () => null;

const loader = async () => (await import('../extensionComponent')).loadExtensionComponent;

describe('a component of an extension', () => {
  beforeEach(() => {
    vi.resetModules();
    runtime.registerRemotes.mockReset();
    runtime.loadRemote.mockReset();
  });

  it('loads once from the extension’s manifest', async () => {
    const load = await loader();

    runtime.loadRemote.mockResolvedValue({ default: Billing });

    await expect(load(BILLING)).resolves.toBe(Billing);
    await expect(load({ ...BILLING })).resolves.toBe(Billing);

    expect(runtime.registerRemotes).toHaveBeenCalledWith(
      [{ name: 'billing_ui', entry: BILLING.manifestUrl }],
      { force: false },
    );
    expect(runtime.loadRemote).toHaveBeenCalledTimes(1);
    expect(runtime.loadRemote).toHaveBeenCalledWith('billing_ui/Billing');
  });

  it('registers one build once for its several components', async () => {
    const load = await loader();

    runtime.loadRemote.mockImplementation(async (id) => ({
      default: id === 'billing_ui/Plans' ? Plans : Billing,
    }));

    await expect(load(BILLING)).resolves.toBe(Billing);
    await expect(load({ ...BILLING, module: './Plans' })).resolves.toBe(Plans);
    expect(runtime.registerRemotes).toHaveBeenCalledTimes(1);
  });

  it('tries again after a failed load', async () => {
    const load = await loader();

    runtime.loadRemote.mockRejectedValueOnce(new Error('Failed to fetch mf-manifest.json'));
    runtime.loadRemote.mockResolvedValueOnce({ default: Billing });

    await expect(load(BILLING)).rejects.toThrow('Failed to fetch');
    await expect(load(BILLING)).resolves.toBe(Billing);
  });

  it('refuses a build without a default component', async () => {
    const load = await loader();

    runtime.loadRemote.mockResolvedValueOnce({ Billing });

    await expect(load(BILLING)).rejects.toThrow('billing_ui has no default export in ./Billing');
  });
});
