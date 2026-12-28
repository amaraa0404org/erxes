// @vitest-environment happy-dom
import { orpc } from '@erxes/core-contract/client';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import { FakeSocket } from '~/lib/__tests__/fakeSocket';
import { useLiveUpdates } from '~/lib/live';
import { queryClient } from '~/lib/queryClient';
import { isSignedOut, useSessionQuery } from '~/modules/auth/session';
import { useExtensionSlots } from '~/modules/extensions/useExtensionSlots';
import { useLicense } from '~/modules/license/useLicense';
import { usePlan } from '~/modules/plan/usePlan';
import { useWorkspacesQuery } from '~/modules/workspaces/workspaces';
import { askForStart } from '../askForStart';
import { useViews } from '~/modules/views/useViews';
import { beginWithStart, takeStartSession } from '../startAnswer';

const START = '/core/v1/start';
const SESSION = { token: 'first', expiresAt: '2026-01-01T00:05:00.000Z', apiUrl: null };

/** What core answers each of the start's calls, asked for alone or together. */
const core = {
  me: { permissions: ['contacts.view'] },
  workspaces: { personal: true, scoped: true, homeOrgId: 'acme', organizations: [] },
  person: { fullName: 'Pat' },
  plugins: { data: [{ name: 'tms' }] },
  plan: { plan: null },
  license: { plugins: [] },
  slots: { plugins: [] },
  favorites: { data: [] },
  supportAccess: { until: null },
  views: { data: [] },
};

const ALONE: Record<string, keyof typeof core> = {
  '/core/v1/auth/me': 'me',
  '/core/v1/workspaces': 'workspaces',
  '/core/v1/personal/me': 'person',
  '/core/v1/plugins': 'plugins',
  '/core/v1/plan': 'plan',
  '/core/v1/license': 'license',
  '/core/v1/extensions/slots': 'slots',
  '/core/v1/favorites': 'favorites',
  '/core/v1/settings/support-access': 'supportAccess',
  '/core/v1/views': 'views',
};

const asked: { path: string; init?: RequestInit }[] = [];
let startAnswers: () => Response | Promise<Response>;

const answer = async (input: Request | string, init?: RequestInit) => {
  const { pathname } = new URL(typeof input === 'string' ? input : input.url, 'http://localhost');

  asked.push({ path: pathname, init });

  if (pathname === START) return startAnswers();

  const part = ALONE[pathname];

  return part ? Response.json(core[part]) : Response.json({ message: pathname }, { status: 500 });
};

const refusal = (status: number, code: string) => () =>
  Response.json({ defined: true, code, status, message: code, data: {} }, { status });

const Parts = () => {
  useLiveUpdates();
  useWorkspacesQuery();
  useLicense();
  useExtensionSlots();
  usePlan();
  useQuery(orpc.favorites.list.queryOptions());
  useQuery(orpc.supportAccess.settings.queryOptions());
  useViews('customer');
  useViews('tms:booking');

  const person = useQuery(orpc.personal.get.queryOptions());
  const plugins = useQuery(orpc.plugins.list.queryOptions());

  return createElement(
    Fragment,
    null,
    person.data?.fullName,
    plugins.data?.data.map(({ name }) => ` ${name}`),
  );
};

/** As the app: nothing but the session is asked for before it is there. */
const App = () => {
  const session = useSessionQuery();

  if (isSignedOut(session.error)) return 'signed out';

  return session.data
    ? createElement(Fragment, null, session.data.permissions.join(), ' ', createElement(Parts))
    : 'loading';
};

let root: Root | undefined;

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

/** Opens the page at `address`: its head first, then erxes. */
const open = async (address: string) => {
  window.history.replaceState(null, '', address);
  askForStart(START, 'X-Erxes-Org', 'X-Erxes-Front');
  beginWithStart(queryClient);

  const container = document.body.appendChild(document.createElement('div'));

  root = createRoot(container);
  act(() =>
    root?.render(createElement(QueryClientProvider, { client: queryClient }, createElement(App))),
  );
  await settle();
};

const shown = () => document.body.textContent;

const shows = (text: string) =>
  vi.waitFor(async () => {
    await settle();
    expect(shown()).toBe(text);
  });

const paths = () => asked.map(({ path }) => path);

beforeAll(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
});

beforeEach(() => {
  startAnswers = () => Response.json({ ...core, pluginSession: SESSION });
  vi.stubGlobal('fetch', answer);
  vi.stubGlobal('WebSocket', FakeSocket);
  vi.stubGlobal('BroadcastChannel', undefined);
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  queryClient.clear();
  asked.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['they are in', true, { 'X-Erxes-Front': '1' }],
  ['they left behind', false, {}],
])('asks once for everything a workspace’s page starts with: one %s', async (_, focused, front) => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(focused);
  await open('/o/acme/tms/bookings?tab=1');

  await shows('contacts.view Pat tms');
  expect(asked).toEqual([
    {
      path: START,
      init: {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'X-Erxes-Org': 'acme', ...front },
        body: JSON.stringify({ page: 'tms' }),
      },
    },
  ]);
});

it('gives the open plugin its first session, once', async () => {
  await open('/o/acme/tms');

  expect(takeStartSession('pms')).toBeUndefined();
  expect(takeStartSession('tms')).toEqual(SESSION);
  expect(takeStartSession('tms')).toBeUndefined();
});

it.each(['/', '/sign-in', '/o', '/o/', '/o/a%2Fb/tms', '/tms'])(
  'asks for nothing early at %s',
  async (address) => {
    await open(address);

    expect(paths()).not.toContain(START);
    await shows('contacts.view Pat tms');
  },
);

it('shows sign-in on the one answer', async () => {
  startAnswers = refusal(401, 'UNAUTHORIZED');
  await open('/o/acme/tms');

  await shows('signed out');
  expect(paths()).toEqual([START]);
});

it.each([
  ['an older core', refusal(404, 'NOT_FOUND')],
  ['too many starts', refusal(429, 'TOO_MANY_REQUESTS')],
  ['a failure', () => new Response('<html>', { status: 502 })],
  ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
])('asks for each part by itself after %s', async (_, failing) => {
  startAnswers = failing;
  await open('/o/acme/tms');

  await shows('contacts.view Pat tms');
  expect(paths().toSorted()).toEqual([START, ...Object.keys(ALONE)].toSorted());
});

it('asks by itself for a part the start left out', async () => {
  const { license, ...rest } = core;

  startAnswers = () => Response.json(rest);
  await open('/o/acme/tms');

  expect(license).toBeDefined();
  expect(paths()).toEqual([START, '/core/v1/license']);
});

it('asks for nothing twice when the live stream goes on from the start’s answer', async () => {
  startAnswers = () => Response.json({ ...core, at: 1234 });
  await open('/o/acme/tms');

  expect(FakeSocket.current().url).toContain('since=1234');
  FakeSocket.current().hello(false);

  await shows('contacts.view Pat tms');
  expect(paths()).toEqual([START]);
});

it('shows what changed between the start’s answer and the live stream', async () => {
  await open('/o/acme/tms');
  expect(paths()).toEqual([START]);

  vi.stubGlobal('fetch', async (input: Request | string, init?: RequestInit) => {
    const { pathname } = new URL(typeof input === 'string' ? input : input.url, location.origin);

    if (pathname === '/core/v1/auth/me') return Response.json({ permissions: ['none'] });

    if (pathname === '/core/v1/plugins') return Response.json({ data: [] });

    return answer(input, init);
  });

  FakeSocket.current().hello();

  await shows('none Pat');
  expect(paths()).toEqual([START, '/core/v1/plan']);
});
