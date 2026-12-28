import {
  INBOX_NEWEST,
  type InboxWorkspace,
  type PendingInvitation,
  type PersonalNotification,
  type Plugin,
  type StreamTopic,
} from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'erxes-ui';
import { getDefaultStore } from 'jotai';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { act, createElement, Fragment, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vite-plus/test';
import { i18nReady } from '~/i18n';
import { type WorkspaceState, WorkspacesContext } from '~/modules/workspaces/workspaces';
import { bellOpenState } from '../bellState';

/** A notification in Lake House unless `fields` says otherwise. */
export const notification = (
  id: string,
  fields: Partial<PersonalNotification> = {},
): PersonalNotification => ({
  id,
  orgId: 'lake',
  source: 'core',
  kind: 'core.note.mentioned',
  title: 'Batzorig mentioned you',
  body: null,
  link: null,
  data: {},
  priority: 'normal',
  entityType: null,
  entityId: null,
  actorType: 'user',
  actorId: 'batzorig',
  actorName: 'Batzorig',
  actorAvatarUrl: null,
  pluginName: null,
  pluginIcon: null,
  readAt: null,
  createdAt: '2026-01-02T00:00:00.000Z',
  ...fields,
});

export const inboxOf = (
  orgId: string,
  name: string,
  notifications: PersonalNotification[] = [],
): InboxWorkspace => ({
  orgId,
  name,
  logoUrl: null,
  unread: notifications.filter(({ readAt }) => !readAt).length,
  notifications: notifications.map((row) => ({ ...row, orgId })),
});

export const invitationTo = (orgId: string, organization: string): PendingInvitation => ({
  orgId,
  organization,
  logoUrl: null,
  role: 'Member',
  inviter: 'Nomin',
  expiresAt: '2026-01-09T00:00:00.000Z',
});

/** What core holds and what it was asked to change. A test sets it, then `refresh`es. */
export const core = {
  workspaces: [] as InboxWorkspace[],
  invitations: [] as PendingInvitation[],
  plugins: [] as { name: string; manifest: Partial<Plugin['manifest']> }[],
  browser: true,
  /** Held back until it resolves: the plugins' translations. */
  pluginsReady: Promise.resolve(),
  changes: [] as { path: string; body: unknown }[],
};

const matching = (rows: PersonalNotification[], query: URLSearchParams) =>
  rows
    .filter(({ readAt }) => query.get('unread') !== 'true' || !readAt)
    .filter(({ priority }) => !query.get('priority') || priority === query.get('priority'))
    .filter(({ source }) => !query.get('source') || source === query.get('source'));

const pageOf = (rows: PersonalNotification[], query: URLSearchParams) => {
  const limit = Number(query.get('limit') ?? 20);

  return Response.json({
    data: rows.slice(0, limit),
    pageInfo: {
      hasNextPage: rows.length > limit,
      hasPreviousPage: false,
      startCursor: null,
      endCursor: null,
    },
  });
};

const answer = async (request: Request) => {
  const { pathname, searchParams: query } = new URL(request.url, 'http://localhost');
  const path = pathname.replace('/core/v1', '');
  const own = core.workspaces.flatMap(({ notifications }) => notifications);

  if (request.method !== 'GET') {
    core.changes.push({ path, body: await request.json().catch(() => null) });

    return Response.json({ ok: true });
  }

  switch (path) {
    case '/personal/inbox':
      return Response.json({
        workspaces: core.workspaces.map((workspace) => ({
          ...workspace,
          notifications: matching(workspace.notifications, query).slice(0, INBOX_NEWEST),
        })),
        invitations: core.invitations,
        browser: core.browser,
      });
    case '/personal/invitations':
      return Response.json(core.invitations);
    case '/workspaces':
      return Response.json(stateOf());
    case '/personal/notifications':
      return pageOf(
        matching(own, query).filter(({ orgId }) => orgId === query.get('organizationId')),
        query,
      );
    case '/notifications':
      return pageOf(matching(own, query), query);
    case '/notifications/unread-count':
      return Response.json({ count: own.filter(({ readAt }) => !readAt).length, bySource: {} });
    case '/notifications/settings':
      return Response.json({ groups: [], email: false, browser: core.browser });
    // As for a member whose role hides the team.
    case '/users':
      return Response.json({ code: 'FORBIDDEN' }, { status: 403 });
    case '/plugins':
      await core.pluginsReady;

      return Response.json({ data: core.plugins });
    default:
      return Response.json({ data: [] });
  }
};

let root: Root | undefined;

/** The person in the workspaces core holds, with the first one open; without an account, null. */
const stateOf = (): WorkspaceState => {
  const organizations = core.workspaces.map(({ orgId, name, logoUrl }) => ({
    orgId,
    name,
    logoUrl,
    role: 'Member',
    userId: `u-${orgId}`,
    owner: false,
    signIn: null,
  }));

  return {
    personal: true,
    scoped: true,
    homeOrgId: organizations[0]?.orgId ?? '',
    organizations,
    current: organizations[0] ?? null,
  };
};

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

/**
 * Shows `screen` as the app does at the address `at`; a `personal` one reads every workspace's
 * notifications.
 */
export const mount = async (
  screen: ReactElement,
  { personal, at = '/' }: { personal: boolean; at?: string },
) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);

  await act(async () =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          MemoryRouter,
          { initialEntries: [at] },
          createElement(
            NuqsAdapter,
            null,
            createElement(
              WorkspacesContext,
              { value: personal ? stateOf() : null },
              createElement(Fragment, null, screen, createElement(Toaster)),
            ),
          ),
        ),
      ),
    ),
  );
  await settle();

  return {
    container,
    /** Reads core again, as a live signal does. */
    refresh: async () => {
      await act(async () =>
        Promise.all([
          client.refetchQueries({ queryKey: orpc.personal.key() }),
          client.refetchQueries({ queryKey: orpc.notifications.key() }),
        ]),
      );
      await settle();
    },
  };
};

/** A live stream that says nothing until a test `signal`s, or reads again itself (`refresh`). */
class SilentStream extends EventTarget {
  static CLOSED = 2;
  static open = new Set<SilentStream>();

  readyState = 1;
  readonly url: string;

  constructor(url: string) {
    super();
    this.url = url;
    SilentStream.open.add(this);
  }

  close() {
    this.readyState = SilentStream.CLOSED;
    SilentStream.open.delete(this);
  }
}

/** The addresses of the streams the page has open. */
export const openStreams = () => [...SilentStream.open].map(({ url }) => url);

/** Says on every open stream that `topics` changed, as core does. */
export const signal = async (...topics: StreamTopic[]) => {
  const data = JSON.stringify({ topics });

  await act(async () =>
    SilentStream.open.forEach((stream) =>
      stream.dispatchEvent(new MessageEvent('changed', { data })),
    ),
  );
  await settle();
};

export const prepare = async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    answer(
      input instanceof Request ? input : new Request(new URL(input, 'http://localhost'), init),
    ),
  );
  vi.stubGlobal('EventSource', SilentStream);
  vi.stubGlobal('BroadcastChannel', undefined);
  await i18nReady;
};

export const reset = () => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = '';
  getDefaultStore().set(bellOpenState, false);
  Object.assign(core, {
    workspaces: [],
    invitations: [],
    plugins: [],
    browser: true,
    pluginsReady: Promise.resolve(),
    changes: [],
  });
};

/** Presses the button named `name` inside `within`. */
export const press = async (name: string, within: ParentNode = document) => {
  const button = [...within.querySelectorAll('button')].find(
    (item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === name,
  );

  if (!button) throw new Error(`No button "${name}"`);

  await act(async () => button.click());
  await settle();
};
