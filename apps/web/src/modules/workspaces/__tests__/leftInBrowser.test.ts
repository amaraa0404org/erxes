// @vitest-environment happy-dom
import { orpc } from '@erxes/core-contract/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { stored } from 'erxes-ui';
import { useAtom } from 'jotai';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { i18nReady } from '~/i18n';
import { useSignOut } from '~/modules/auth/session';
import { WorkspaceGate } from '../WorkspaceGate';

vi.mock('~/modules/auth/session', async (original) => ({
  ...(await original<object>()),
  useSession: () => ({ user: { id: 'saraa' } }),
}));

const draftState = stored({ key: 'tms:registration-draft', schema: z.string(), initial: '' });

let root: Root | undefined;

/** A page with a draft on it, whose sign-out leaves the page as it is. */
const Page = () => {
  const [draft, setDraft] = useAtom(draftState);
  const signOut = useSignOut(() => undefined);

  return createElement(
    'main',
    null,
    createElement('output', null, draft),
    createElement('button', { id: 'type', onClick: () => setDraft('Gobi Travel LLC') }),
    createElement('button', { id: 'sign-out', onClick: () => signOut.mutate(undefined) }),
  );
};

const open = async (member: string) => {
  const client = new QueryClient();

  client.setQueryData(orpc.workspaces.list.queryKey(), {
    personal: false,
    scoped: false,
    homeOrgId: 'gobi',
    organizations: [
      {
        orgId: 'gobi',
        name: 'Gobi',
        logoUrl: null,
        role: 'Owner',
        userId: member,
        owner: false,
        signIn: null,
      },
    ],
  });

  root = createRoot(document.body.appendChild(document.createElement('div')));

  await act(async () =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(MemoryRouter, null, createElement(WorkspaceGate, null, createElement(Page))),
      ),
    ),
  );
};

const close = () => act(async () => root?.unmount());

const press = (id: string) =>
  act(async () => document.querySelector<HTMLButtonElement>(`#${id}`)?.click());

const shown = () => document.querySelector('output')?.textContent;

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
});

afterEach(async () => {
  await close();
  document.body.innerHTML = '';
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

describe('what somebody left, on a browser others use too', () => {
  it('is there again after their session ran out, and gone once another account signs in', async () => {
    await open('saraa');
    await press('type');
    await close();
    document.body.innerHTML = '';

    await open('saraa');
    expect(shown()).toBe('Gobi Travel LLC');
    await close();
    document.body.innerHTML = '';

    await open('bat');
    expect(shown()).toBe('');
    expect(JSON.stringify(window.localStorage)).not.toContain('Gobi Travel');
  });

  it('leaves the page of another tab at once, which loads anew', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockReturnValue(undefined);

    await open('saraa');
    await press('type');

    // As the browser tells this tab that another one signed them out.
    await act(async () =>
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'erxes:account:members', newValue: null }),
      ),
    );

    expect(document.body.textContent).toBe('');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('is gone once they sign out', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ ok: true, workspaces: ['gobi'] }));
    await open('saraa');
    await press('type');
    expect(shown()).toBe('Gobi Travel LLC');
    window.localStorage.setItem('written-by-a-library', 'Gobi Travel LLC');
    window.localStorage.setItem('erxes:o:gobi:view:table:prefs:products', '{}');

    await press('sign-out');
    await vi.waitFor(() => expect(shown()).toBe(''));
    expect(Object.keys(window.localStorage)).toEqual(['erxes:o:gobi:view:table:prefs:products']);
  });
});
