// @vitest-environment happy-dom
import type { PersonalIdentity } from '@erxes/core-contract';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { App } from '~/App';
import { queryClient } from '~/lib/queryClient';
import {
  openStreams,
  prepare,
  reset,
  signal,
} from '~/modules/notifications/__tests__/inboxHarness';
import { PERSON } from '~/modules/personal/__tests__/person';

const LAKE = { orgId: 'lake', name: 'Lake House', logoUrl: null };

let person: PersonalIdentity;

const answer = (path: string) => {
  switch (path) {
    case '/core/v1/auth/me':
      return Response.json(
        { defined: true, code: 'WORKSPACE_UNAVAILABLE', status: 403, message: 'No workspace' },
        { status: 403 },
      );
    case '/core/v1/personal/me':
      return Response.json(person);
    default:
      return Response.json([]);
  }
};

/** Waits, as React draws, until the page shows what `check` wants. */
const until = (check: () => void) =>
  vi.waitFor(async () => {
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    check();
  });

afterEach(() => {
  reset();
  queryClient.clear();
});

it('goes on to the workspace somebody works in once its owner restores it', async () => {
  await prepare();
  vi.stubGlobal('fetch', async (input: string | URL | Request) =>
    answer(new URL(input instanceof Request ? input.url : input, 'http://localhost').pathname),
  );
  person = { ...PERSON, deleted: [{ ...LAKE, owned: null }] };

  const container = document.createElement('div');
  const root = createRoot(container);

  document.body.append(container);
  await act(async () => root.render(createElement(App)));
  await until(() =>
    expect(document.querySelector('h1')?.textContent).toBe('Lake House was deleted'),
  );
  expect(openStreams()).toEqual(['/core/v1/personal/stream']);

  person = {
    ...PERSON,
    organizations: [{ ...LAKE, role: 'Member', userId: 'u-lake', owner: false, signIn: null }],
  };
  await signal('workspaces');

  await until(() => expect(document.querySelector('a[href^="/o/lake"]')).not.toBeNull());
  act(() => root.unmount());
});
