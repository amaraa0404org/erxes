// @vitest-environment happy-dom
import type { IntegrationScope } from '@erxes/core-contract';
import { act, createElement, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { type WorkspaceState, WorkspacesContext } from '~/modules/workspaces/workspaces';
import { useConnectionScope } from '../ConnectionScope';

/** What the signed-in member's role allows. */
const permissions = vi.hoisted((): { granted: string[] } => ({ granted: [] }));

vi.mock('~/modules/auth/session', () => ({
  useCan: () => (action: string) => permissions.granted.includes(action),
}));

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
  userId: 'u-nw',
  logoUrl: null,
  owner: false,
  signIn: null,
};

const LINKED: WorkspaceState = {
  personal: true,
  scoped: true,
  homeOrgId: TUUL.orgId,
  organizations: [TUUL, NORTHWIND],
  current: TUUL,
};

const SHEETS: { scopes: IntegrationScope[]; permission: string } = {
  scopes: ['org', 'personal'],
  permission: 'sheets.manage',
};

let root: Root | undefined;
let seen: ReturnType<typeof useConnectionScope> | undefined;

const Probe = ({ wanted }: { wanted?: IntegrationScope }) => {
  const scope = useConnectionScope(SHEETS, wanted);

  useLayoutEffect(() => {
    seen = scope;
  }, [scope]);

  return null;
};

/** The scopes a member may connect Sheets for, in `state`, asking for `wanted`. */
const scopeIn = (state: WorkspaceState | null, wanted?: IntegrationScope) => {
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      createElement(WorkspacesContext, { value: state }, createElement(Probe, { wanted })),
    ),
  );

  return seen;
};

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  permissions.granted = [];
});

describe('who a new connection serves', () => {
  it('is always the organisation with linked organisations: personal ones live on Profile', () => {
    permissions.granted = ['sheets.manage'];

    expect(scopeIn(LINKED, 'personal')).toMatchObject({ open: ['org'], scope: 'org' });
  });

  it('offers nothing with linked organisations to a member who cannot manage it', () => {
    expect(scopeIn(LINKED)).toMatchObject({ open: [], scope: 'org' });
  });

  it('still lets one organisation alone connect for the member or, if allowed, for everyone', () => {
    expect(scopeIn(null)).toMatchObject({ open: ['personal'], scope: 'personal' });

    act(() => root?.unmount());
    permissions.granted = ['sheets.manage'];

    expect(scopeIn(null, 'personal')).toMatchObject({
      open: ['org', 'personal'],
      scope: 'personal',
    });
  });
});
