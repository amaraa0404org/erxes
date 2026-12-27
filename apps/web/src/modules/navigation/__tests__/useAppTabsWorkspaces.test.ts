// @vitest-environment happy-dom
import { IconCalculator, IconUsers } from '@tabler/icons-react';
import { act, createElement, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { type WorkspaceState, WorkspacesContext } from '~/modules/workspaces/workspaces';
import { type NavApp, SETTINGS_APP } from '../apps';
import { useAppTabs } from '../useAppTabs';

const ACCOUNTING: NavApp = {
  id: 'accounting',
  label: 'Accounting',
  icon: IconCalculator,
  path: 'accounting',
  kind: 'plugin',
};

const HR: NavApp = { id: 'hr', label: 'HR', icon: IconUsers, path: 'hr', kind: 'plugin' };

const TUUL = {
  orgId: 'tuul',
  name: 'Tuul',
  role: 'Owner',
  userId: 'u-ana',
  logoUrl: null,
  owner: false,
  signIn: null,
};

const NORTHWIND = {
  orgId: 'northwind',
  name: 'Northwind',
  role: 'Member',
  userId: 'u-ana-nw',
  logoUrl: null,
  owner: false,
  signIn: null,
};

const stateIn = (current: typeof TUUL, organizations = [TUUL, NORTHWIND]): WorkspaceState => ({
  personal: true,
  scoped: true,
  homeOrgId: TUUL.orgId,
  organizations,
  current,
});

let root: Root | undefined;
let shown: NavApp[] = [];
let openTab: (tab: NavApp) => void = () => undefined;
let closeTab: (id: string) => void = () => undefined;

/** The router's address, query included. */
let at = '';

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** The tab bar's state at `path`, with a button that visits `visit` in the router. */
const Tabs = ({ visit }: { visit?: string }) => {
  const { tabs, open, close } = useAppTabs([ACCOUNTING, HR]);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  useLayoutEffect(() => {
    shown = tabs;
    openTab = open;
    closeTab = close;
    at = pathname + search;
  }, [tabs, open, close, pathname, search]);

  return createElement('button', { onClick: () => visit && void navigate(visit) });
};

/** Renders a page in `state`'s organisation (none: one organisation alone) at `path`, then visits `visit` there. */
const pageIn = async (state: WorkspaceState | null, path: string, visit?: string) => {
  act(() => root?.unmount());

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(
        WorkspacesContext,
        { value: state },
        createElement(MemoryRouter, { initialEntries: [path] }, createElement(Tabs, { visit })),
      ),
    );
  });

  if (visit) act(() => document.querySelector('button')?.click());
};

describe('app tabs across workspaces', () => {
  it('are each workspace’s own, there again and where they were on the way back', async () => {
    await pageIn(stateIn(TUUL), '/hr', '/accounting/journal?year=2026');
    await pageIn(stateIn(NORTHWIND), '/hr');

    expect(shown.map(({ id }) => id)).toEqual(['hr']);

    await pageIn(stateIn(TUUL), '/hr');

    expect(shown.map(({ id }) => id)).toEqual(['hr', 'accounting']);

    act(() => openTab(ACCOUNTING));

    expect(at).toBe('/accounting/journal?year=2026');
  });

  it('close in one workspace and stay in the others', async () => {
    await pageIn(stateIn(TUUL), '/hr', '/accounting');
    await pageIn(stateIn(NORTHWIND), '/hr', '/accounting');
    act(() => closeTab('accounting'));

    expect(shown.map(({ id }) => id)).toEqual(['hr']);

    await pageIn(stateIn(TUUL), '/hr');

    expect(shown.map(({ id }) => id)).toEqual(['hr', 'accounting']);
  });

  it('leave the organisation’s settings to its own button, which returns where it was', async () => {
    await pageIn(stateIn(TUUL), '/hr', '/settings/roles?tab=members');

    expect(shown.map(({ id }) => id)).not.toContain('settings');
    expect(shown.map(({ id }) => id)).toContain('hr');

    await pageIn(stateIn(TUUL), '/hr');
    act(() => openTab(SETTINGS_APP));

    expect(at).toBe('/settings/roles?tab=members');
  });

  it('leave settings to the gear for one organisation alone', async () => {
    await pageIn(null, '/hr', '/settings/general');

    expect(shown.map(({ id }) => id)).not.toContain('settings');
    expect(shown.map(({ id }) => id)).toContain('hr');
  });

  it('drop the tabs of a workspace the session no longer works in', async () => {
    await pageIn(stateIn(NORTHWIND), '/hr', '/accounting');
    await pageIn(stateIn(TUUL, [TUUL]), '/hr');
    await pageIn(stateIn(NORTHWIND), '/hr');

    expect(shown.map(({ id }) => id)).toEqual(['hr']);
  });
});
