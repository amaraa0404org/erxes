import { describe, expect, it } from 'vite-plus/test';
import { revalidateTabs, tabOwnerOf } from '../useAppTabsState';

const ana = JSON.stringify(['tuul', 'u-ana']);

const saved = {
  owner: ana,
  tabs: [
    { orgId: 'tuul', appId: 'contacts' },
    { orgId: 'northwind', appId: 'sales' },
    { orgId: 'globex', appId: 'hr' },
  ],
  last: {
    tuul: { contacts: '/contacts/customers/c1' },
    northwind: { sales: '/sales/deals?board=b1' },
    globex: { hr: '/hr/leave' },
  },
};

describe('personal tabs', () => {
  it('belong to the session’s home member', () => {
    const state = {
      personal: true,
      scoped: true,
      homeOrgId: 'tuul',
      organizations: [
        {
          orgId: 'tuul',
          name: 'Tuul',
          role: 'Owner',
          userId: 'u-ana',
          logoUrl: null,
          owner: false,
          signIn: null,
        },
      ],
      current: null,
    };

    expect(tabOwnerOf(state)).toBe(ana);
    expect(tabOwnerOf(null)).toBe('');
  });

  it('keep the tabs of this organisation and of the others the session still works in', () => {
    const kept = revalidateTabs(saved, {
      owner: ana,
      here: 'tuul',
      allowed: new Set(['tuul', 'northwind']),
    });

    expect(kept.tabs.map(({ orgId, appId }) => `${orgId}/${appId}`)).toEqual([
      'tuul/contacts',
      'northwind/sales',
    ]);
    // Where Globex's tab was leaves the browser with it.
    expect(Object.keys(kept.last)).toEqual(['tuul', 'northwind']);
  });

  it('are unchanged when nothing was lost, so reading them writes nothing', () => {
    const allowed = new Set(['tuul', 'northwind', 'globex']);

    expect(revalidateTabs(saved, { owner: ana, here: 'tuul', allowed })).toBe(saved);
  });

  it('read as none for anyone else signed in on this browser', () => {
    const bold = JSON.stringify(['globex', 'u-bold']);

    expect(revalidateTabs(saved, { owner: bold, here: 'globex', allowed: null })).toEqual({
      owner: bold,
      tabs: [],
      last: {},
    });
  });
});
