import { createStore } from 'jotai';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';

/** A Storage over a Map, as a browser's localStorage behaves. */
const memoryStorage = (): Storage => {
  const items = new Map<string, string>();

  return {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    clear: () => items.clear(),
  };
};

const local = memoryStorage();

/** erxes-ui as a page at `pathname` loads it, sharing one browser's storage. */
const pageAt = async (pathname: string) => {
  vi.resetModules();
  vi.stubGlobal('location', new URL(`https://erxes.example${pathname}`));
  vi.stubGlobal('window', {
    localStorage: local,
    sessionStorage: memoryStorage(),
    addEventListener: () => {},
    removeEventListener: () => {},
  });

  const [{ stored, forgetStored, forgetWorkspaceStorage }, { readImage }, { workspaceBasePath }] =
    await Promise.all([import('../lib/stored'), import('./core'), import('./workspace')]);

  const tabs = stored({ key: 'erxes:tabs:open', schema: z.array(z.string()), initial: [] });
  const theme = stored({ key: 'erxes:ui:theme', schema: z.string(), initial: 'system' });

  return { tabs, theme, forgetStored, forgetWorkspaceStorage, readImage, workspaceBasePath };
};

describe('a page under /o/<orgId>/', () => {
  afterEach(() => {
    local.clear();
    vi.unstubAllGlobals();
  });

  it('keeps each organisation’s stored values apart, and shared preferences shared', async () => {
    const a = await pageAt('/o/org-a/contacts');

    createStore().set(a.tabs, ['contacts']);
    createStore().set(a.theme, 'dark');

    const b = await pageAt('/o/org-b/');

    expect(createStore().get(b.tabs)).toEqual([]);
    expect(createStore().get(b.theme)).toBe('dark');

    const again = await pageAt('/o/org-a/');

    expect(createStore().get(again.tabs)).toEqual(['contacts']);
    expect(local.getItem('erxes:o:org-a:tabs:open')).toBe('["contacts"]');
    expect(local.getItem('erxes:tabs:open')).toBeNull();
  });

  it('keeps an unscoped page’s keys as they were', async () => {
    const page = await pageAt('/products');

    createStore().set(page.tabs, ['products']);

    expect(local.getItem('erxes:tabs:open')).toBe('["products"]');
    expect(page.readImage('/core/v1/files/f1/download')).toBe('/core/v1/files/f1/download');
    expect(page.workspaceBasePath()).toBe('');
  });

  it('forgets one organisation’s values and no other’s', async () => {
    const page = await pageAt('/o/org-b/');

    local.setItem('erxes:o:org-a:tabs:open', '[]');
    local.setItem('erxes:o:org-b:tabs:open', '[]');
    local.setItem('erxes:ui:theme', '"dark"');

    page.forgetWorkspaceStorage('org-a');

    expect(local.getItem('erxes:o:org-a:tabs:open')).toBeNull();
    expect(local.getItem('erxes:o:org-b:tabs:open')).toBe('[]');
    expect(local.getItem('erxes:ui:theme')).toBe('"dark"');
  });

  it('forgets one value in every organisation', async () => {
    const page = await pageAt('/o/org-b/');

    local.setItem('erxes:tabs:open', '[]');
    local.setItem('erxes:o:org-a:tabs:open', '[]');
    local.setItem('erxes:o:org-b:tabs:open', '[]');
    local.setItem('erxes:o:org-b:tabs:closed', '[]');

    page.forgetStored('erxes:tabs:open');

    expect(local.length).toBe(1);
    expect(local.getItem('erxes:o:org-b:tabs:closed')).toBe('[]');
  });

  it('shows core files from the page’s organisation', async () => {
    const page = await pageAt('/o/org-a/settings');

    expect(page.readImage('/core/v1/files/f1/download')).toBe(
      '/core/v1/files/f1/download?erxesOrg=org-a',
    );
    expect(page.readImage('photo.jpg')).toBe('/core/v1/read-file?key=photo.jpg&erxesOrg=org-a');
    expect(page.readImage('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
    expect(page.workspaceBasePath()).toBe('/o/org-a');
  });
});
