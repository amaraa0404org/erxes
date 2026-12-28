import { createStore, getDefaultStore } from 'jotai';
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

const everyValue = () =>
  Array.from({ length: local.length }, (_, index) => local.getItem(local.key(index) ?? ''));

/** erxes-ui as a page at `pathname` loads it, sharing one browser's storage. */
const pageAt = async (pathname: string) => {
  const heard: ((event: Partial<StorageEvent>) => void)[] = [];
  const session = memoryStorage();

  vi.resetModules();
  vi.stubGlobal('location', new URL(`https://erxes.example${pathname}`));
  vi.stubGlobal('window', {
    localStorage: local,
    sessionStorage: session,
    addEventListener: (_type: string, hear: (event: Partial<StorageEvent>) => void) =>
      void heard.push(hear),
    removeEventListener: () => {},
  });

  const [{ stored, ...storage }, { readImage }, { workspaceBasePath }] = await Promise.all([
    import('../lib/stored'),
    import('./core'),
    import('./workspace'),
  ]);

  const tabs = stored({ key: 'erxes:tabs:open', schema: z.array(z.string()), initial: [] });
  const theme = stored({ key: 'erxes:ui:theme', schema: z.string(), initial: 'system' });

  const width = stored({ key: 'pms:list-width', schema: z.number(), initial: 300, view: true });
  const draft = stored({ key: 'tms:registration-draft', schema: z.string(), initial: '' });

  const note = stored({ key: 'tms:note', schema: z.string(), initial: '', session: true });

  /** Another tab of the browser wrote who it keeps its values for, or null: nobody. */
  const hear = (newValue: string | null) =>
    heard.forEach((tell) => tell({ key: 'erxes:account:members', newValue }));

  return {
    tabs,
    theme,
    width,
    draft,
    note,
    session,
    hear,
    ...storage,
    readImage,
    workspaceBasePath,
  };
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

  it('keeps a plugin’s values with their organisation, and drops them once it is left', async () => {
    const a = await pageAt('/o/org-a/tms');

    createStore().set(a.width, 420);
    createStore().set(a.draft, 'Gobi Travel LLC');

    const b = await pageAt('/o/org-b/tms');

    expect(createStore().get(b.width)).toBe(300);
    expect(createStore().get(b.draft)).toBe('');

    b.forgetWorkspaceStorage('org-a');
    expect(local.length).toBe(0);
  });

  it('forgets all but the views once they sign out, in every organisation, whoever wrote it', async () => {
    const a = await pageAt('/o/org-a/tms');

    createStore().set(a.draft, 'Gobi Travel LLC');
    createStore().set(a.width, 420);
    createStore().set(a.theme, 'dark');

    const b = await pageAt('/o/org-b/tms');
    const store = getDefaultStore();

    // An older version's copy, a plugin that writes past `stored`, a library.
    local.setItem('tms:registration-draft:7', '"Passport of Bat LLC"');
    b.session.setItem('some-library', 'LLC');
    store.set(b.draft, 'Lake House LLC');
    b.forgetPerson({ orgIds: ['org-a', 'org-b'], account: true });

    // The page still shows for a moment, and what runs in it writes on.
    store.set(b.draft, 'Lake House LLC, again');

    expect(new Set(everyValue())).toEqual(new Set(['"dark"', '420']));
    expect(b.session.length).toBe(0);
    expect(createStore().get((await pageAt('/o/org-a/tms')).width)).toBe(420);
  });

  it('keeps how somebody arranged a screen before that became a view, until they arrange it anew', async () => {
    local.setItem('erxes:o:org-a:pms:list-width', '420');

    const a = await pageAt('/o/org-a/pms');

    expect(createStore().get(a.width)).toBe(420);
    a.forgetPerson({ orgIds: ['org-a'], account: true });
    expect(createStore().get((await pageAt('/o/org-a/pms')).width)).toBe(420);

    local.setItem('erxes:o:org-b:pms:list-width', '420');
    local.setItem('erxes:o:org-b:view:pms:list-width', '360');
    expect(createStore().get((await pageAt('/o/org-b/pms')).width)).toBe(360);
    expect(local.getItem('erxes:o:org-b:pms:list-width')).toBeNull();
  });

  it('keeps what is there for whose it is, in any of their organisations, and for nobody else', async () => {
    const saraa = [
      { orgId: 'org-a', userId: 'saraa-in-a' },
      { orgId: 'org-b', userId: 'saraa-in-b' },
    ];

    const a = await pageAt('/o/org-a/tms');

    a.keepOnlyFor(saraa);
    createStore().set(a.draft, 'Gobi Travel LLC');
    createStore().set(a.width, 420);

    // Signed in again, and in one organisation more.
    const again = await pageAt('/o/org-a/tms');

    again.keepOnlyFor([...saraa, { orgId: 'org-c', userId: 'saraa-in-c' }]);
    expect(createStore().get(again.draft)).toBe('Gobi Travel LLC');

    const other = await pageAt('/o/org-b/tms');

    other.keepOnlyFor([{ orgId: 'org-b', userId: 'bat-in-b' }]);
    expect(JSON.stringify(everyValue())).not.toContain('LLC');

    const back = await pageAt('/o/org-a/tms');

    expect(createStore().get(back.draft)).toBe('');
    expect(createStore().get(back.width)).toBe(420);
  });

  it('keeps each organisation’s to who works there, when they signed in to each', async () => {
    const tuya = { orgId: 'org-a', userId: 'tuya-in-a' };
    const a = await pageAt('/o/org-a/tms');

    a.keepOnlyFor([tuya, { orgId: 'org-b', userId: 'tuya-in-b' }]);
    createStore().set(a.draft, 'Gobi Travel LLC');

    const b = await pageAt('/o/org-b/tms');

    createStore().set(b.draft, 'Lake House LLC');
    // Out of one: the other's stay.
    b.forgetPerson({ orgIds: ['org-b'], account: false });
    expect(local.getItem('erxes:o:org-b:tms:registration-draft')).toBeNull();

    const next = await pageAt('/o/org-b/tms');

    next.keepOnlyFor([tuya, { orgId: 'org-b', userId: 'bat-in-b' }]);
    createStore().set(next.draft, 'Bat LLC');

    // Tuya there again, while the session in the first ran out: hers are kept, Bat's are not.
    const again = await pageAt('/o/org-b/tms');

    again.keepOnlyFor([tuya, { orgId: 'org-b', userId: 'tuya-in-b' }]);
    expect(getDefaultStore().get(again.draft)).toBe('');
    again.keepOnlyFor([{ orgId: 'org-b', userId: 'tuya-in-b' }]);
    expect(createStore().get((await pageAt('/o/org-a/tms')).draft)).toBe('Gobi Travel LLC');
  });

  it('gives what an old address handed over from nobody to who signs in there next', async () => {
    local.setItem('erxes:account:members', 'org-a:*');
    local.setItem('erxes:o:org-a:tms:registration-draft', '"Gobi Travel LLC"');

    const page = await pageAt('/o/org-a/tms');

    page.keepOnlyFor([{ orgId: 'org-a', userId: 'saraa' }]);
    expect(createStore().get(page.draft)).toBe('Gobi Travel LLC');
    page.keepOnlyFor([{ orgId: 'org-a', userId: 'bat' }]);
    expect(getDefaultStore().get(page.draft)).toBe('');
  });

  it('ends in a tab left open once another one signs the person out', async () => {
    const page = await pageAt('/o/org-a/tms');
    const store = getDefaultStore();

    const saraa = [{ orgId: 'org-a', userId: 'saraa' }];

    page.keepOnlyFor(saraa);
    const onEnd = vi.fn<() => void>();

    page.endWithPerson(saraa, onEnd);
    store.set(page.note, 'Gobi Travel LLC');

    page.hear('org-b:saraa-in-b,org-a:saraa');
    expect(store.get(page.note)).toBe('Gobi Travel LLC');
    expect(onEnd).not.toHaveBeenCalled();

    page.hear(null);
    expect(store.get(page.note)).toBe('');
    expect(onEnd).toHaveBeenCalledOnce();
    store.set(page.note, 'Gobi Travel LLC');
    expect(page.session.length).toBe(0);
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
