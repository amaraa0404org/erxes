// @vitest-environment happy-dom
import { orpc } from '@erxes/core-contract/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { i18nReady } from '~/i18n';
import { WorkspaceMenu } from '../WorkspaceMenu';
import { type WorkspaceState, WorkspacesContext } from '../workspaces';

vi.mock(
  '~/modules/auth/session',
  async () => (await import('~/modules/onboarding/__tests__/sessionStub')).sessionModule,
);

const workspace = (orgId: string, name: string, role: string) => ({
  orgId,
  name,
  role,
  userId: `u-${orgId}`,
  logoUrl: null,
  owner: false,
  signIn: null,
});

const ACME = workspace('o1', 'Acme', 'Owner');
const NORTHWIND = workspace('northwind', 'Northwind', 'Member');

const stateOf = (personal: boolean, ...organizations: (typeof ACME)[]): WorkspaceState => ({
  personal,
  scoped: true,
  homeOrgId: ACME.orgId,
  organizations,
  current: ACME,
});

let root: Root | undefined;

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

interface Standing {
  organizationStatus?: 'active' | 'suspended';
  /** An extension sells the workspace's plan: it has a Billing page. */
  billing?: boolean;
  /** Those the member moves between on a server without accounts (`ORG_SWITCHER`). */
  organizations?: { id: string; name: string }[];
}

/** The workspace's button in the bar; three things are unread in Northwind. */
const render = async (
  state: WorkspaceState,
  { organizationStatus = 'active', billing = false, organizations = [] }: Standing = {},
) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        workspaces: state.organizations.map(({ orgId, name, logoUrl }) => ({
          orgId,
          name,
          logoUrl,
          unread: orgId === NORTHWIND.orgId ? 3 : 0,
          notifications: [],
        })),
        invitations: [],
        browser: false,
      }),
    ),
  );

  const container = document.createElement('div');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  client.setQueryData(orpc.auth.organizations.queryKey({ input: {} }), { data: organizations });
  client.setQueryData(orpc.saas.plan.queryKey(), {
    saas: false,
    owners: [],
    pluginsManaged: false,
    aiManaged: false,
    aiLocked: false,
    organizationStatus,
    closedReason: null,
    plugins: [],
    checkedAt: null,
  });
  client.setQueryData(orpc.extensions.slots.queryKey(), {
    store: null,
    marketplace: [],
    plugin: [],
    billing: billing
      ? {
          extension: 'shop',
          manifestUrl: '/shop/manifest.json',
          remote: 'shop',
          module: './Billing',
        }
      : null,
    credits: null,
    contactHost: null,
  });

  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          WorkspacesContext,
          { value: state },
          createElement(MemoryRouter, null, createElement(WorkspaceMenu)),
        ),
      ),
    );
  });
  await settle();

  return container.querySelector('button');
};

const items = () =>
  [...document.querySelectorAll('[role="menuitem"]')].map((item) => ({
    name: item.getAttribute('aria-label') ?? item.textContent,
    href: item.getAttribute('href'),
    current: item.getAttribute('aria-current') === 'true',
  }));

const open = async (button: HTMLButtonElement | null) => {
  await act(async () => button?.click());
  await vi.waitFor(async () => {
    await settle();
    expect(items().length).toBeGreaterThan(0);
  });
};

describe('the workspace menu', () => {
  it('starts with the person’s workspaces: a link each, this one marked, then adding one', async () => {
    await open(await render(stateOf(true, ACME, NORTHWIND)));

    expect(items().slice(0, 4)).toEqual([
      { name: 'Acme, Owner', href: '/o/o1/', current: true },
      { name: 'Northwind, Member, 3 unread', href: '/o/northwind/', current: false },
      { name: 'Add a workspace', href: null, current: false },
      { name: 'Workspace settings', href: '/settings/general', current: false },
    ]);
  });

  it('says on its button that another workspace has something unread', async () => {
    const button = await render(stateOf(true, ACME, NORTHWIND));

    expect(button?.getAttribute('aria-label')).toBe(
      'Acme, workspace menu, 3 unread in other workspaces',
    );
  });

  it('lists the only workspace too, and nothing unread elsewhere', async () => {
    const button = await render(stateOf(true, ACME));

    expect(button?.getAttribute('aria-label')).toBe('Acme, workspace menu');
    await open(button);
    expect(items().map(({ name }) => name)).toEqual(
      expect.arrayContaining(['Acme, Owner', 'Add a workspace', 'Leave workspace']),
    );
  });

  it('has no workspaces to pick on a server with one and no accounts', async () => {
    await open(await render(stateOf(false, ACME)));

    expect(items()[0]?.name).toBe('Workspace settings');
    expect(items().map(({ name }) => name)).not.toContain('Add a workspace');
  });

  it('lists the organisations a member moves between on a server without accounts', async () => {
    const organizations = [ACME, NORTHWIND].map(({ orgId, name }) => ({ id: orgId, name }));

    await open(await render(stateOf(false, ACME), { organizations }));

    const choices = [...document.querySelectorAll('[role="menuitemradio"]')];

    expect(choices.map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([
      ['Acme', 'true'],
      ['Northwind', 'false'],
    ]);
  });

  it('leads to Billing where an extension bills workspaces', async () => {
    await open(await render(stateOf(true, ACME), { billing: true }));

    expect(items()).toContainEqual({ name: 'Billing', href: '/settings/billing', current: false });
  });

  it('keeps what works in a closed workspace: the others and leaving', async () => {
    const closed = { organizationStatus: 'suspended', billing: true } as const;

    await open(await render(stateOf(true, ACME, NORTHWIND), closed));

    expect(items().map(({ name }) => name)).toEqual([
      'Acme, Owner',
      'Northwind, Member, 3 unread',
      'Add a workspace',
      'Leave workspace',
    ]);
  });
});
