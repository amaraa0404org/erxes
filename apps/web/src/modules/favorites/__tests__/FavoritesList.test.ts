// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { i18nReady } from '~/i18n';
import { type WorkspaceState, WorkspacesContext } from '~/modules/workspaces/workspaces';
import { FavoritesList } from '../FavoritesList';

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

const favorite = (id: string, label: string, path: string) => ({
  id,
  label,
  path,
  position: 1,
  createdAt: '2026-12-16T09:00:00.000Z',
});

/** Each organisation's favorites, by the organisation its request names. */
const FAVORITES: Record<string, ReturnType<typeof favorite>[]> = {
  '': [favorite('f1', 'VIP customers', '/contacts/customers?view=vip')],
  northwind: [favorite('f2', 'Q4 deals', '/sales/deals?board=q4')],
};

let root: Root | undefined;
const asked: (string | null)[] = [];

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  asked.length = 0;
  vi.unstubAllGlobals();
});

const render = async (state: WorkspaceState) => {
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      const org = request.headers.get('X-Erxes-Org');

      asked.push(org);

      return Promise.resolve(Response.json({ data: FAVORITES[org ?? ''] ?? [] }));
    }),
  );

  const container = document.createElement('div');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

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
          createElement(
            MemoryRouter,
            null,
            createElement(FavoritesList, { onOpen: () => undefined }),
          ),
        ),
      ),
    );
  });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

  return [...container.querySelectorAll('a')].map((link) => [
    link.textContent,
    link.getAttribute('href'),
  ]);
};

describe('favorites across workspaces', () => {
  it('lists each workspace’s favorites under its name, opening there', async () => {
    const links = await render({
      personal: true,
      scoped: true,
      homeOrgId: TUUL.orgId,
      organizations: [TUUL, NORTHWIND],
      current: TUUL,
    });

    expect(links).toEqual([
      ['VIP customers', '/contacts/customers?view=vip'],
      ['Q4 deals', '/o/northwind/sales/deals?board=q4'],
    ]);
    expect(document.body.textContent).toContain('Northwind');
    expect(asked).toContain('northwind');
  });

  it('lists this workspace’s alone, asking no other, with one workspace', async () => {
    const links = await render({
      personal: true,
      scoped: true,
      homeOrgId: TUUL.orgId,
      organizations: [TUUL],
      current: TUUL,
    });

    expect(links).toEqual([['VIP customers', '/contacts/customers?view=vip']]);
    expect(asked).not.toContain('northwind');
  });
});
