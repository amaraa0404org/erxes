// @vitest-environment happy-dom
import type { PersonalIdentity } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'erxes-ui';
import { act, createElement, Fragment, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { i18nReady } from '~/i18n';
import {
  button,
  click,
  submit,
  text,
  type,
} from '~/modules/onboarding/__tests__/onboardingActions';
import { PERSON } from '~/modules/personal/__tests__/person';
import { DeletedWorkspaces, personQuery } from '~/modules/workspaces/delete/DeletedWorkspaces';
import { WorkspacesContext } from '~/modules/workspaces/workspaces';
import { ClosedWorkspace } from '../ClosedWorkspace';

// The page is the closed workspace's own, as its address says.
vi.hoisted(() => window.history.replaceState({}, '', '/o/lake/'));

interface Sent {
  method: string;
  url: string;
  org: string | null;
  body: unknown;
}

/** What the server's extension holds, and what it was asked. */
const host = {
  appeal: null as { message: string; at: number } | null,
  status: 200,
  asked: [] as Sent[],
};

const LAKE = { orgId: 'lake', name: 'Lake House', logoUrl: null };

const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = new Request(
    new URL(input instanceof Request ? input.url : input, location.href),
    {
      ...init,
      ...(input instanceof Request ? { headers: input.headers, method: input.method } : {}),
    },
  );

  if (!request.url.includes('/x/host/appeal')) return Response.json({ data: [] });

  const body: unknown = request.method === 'POST' ? await request.json() : null;

  host.asked.push({
    method: request.method,
    url: new URL(request.url).pathname,
    org: request.headers.get('x-erxes-org'),
    body,
  });

  if (request.method === 'GET') return Response.json({ appeal: host.appeal });

  if (host.status !== 200) return Response.json({ code: 'TOO_SOON' }, { status: host.status });

  const { message } = z.object({ message: z.string() }).parse(body);

  host.appeal = { message, at: Date.parse('2027-01-02T03:04:05Z') };

  return Response.json({ appeal: host.appeal });
};

/** A stream that says nothing. */
class SilentStream extends EventTarget {
  static CLOSED = 2;
  readyState = 1;
  close() {
    this.readyState = SilentStream.CLOSED;
  }
}

let root: Root | undefined;

interface Shown {
  owner?: boolean;
  /** The extension that takes messages, if the server has one. */
  contactHost?: string | null;
  deleted?: PersonalIdentity['deleted'];
}

const show = async (
  screen: ReactElement,
  { owner = true, contactHost = 'host', deleted = [] }: Shown = {},
) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const current = { ...LAKE, role: 'Owner', userId: 'u', owner, signIn: null };

  client.setQueryData(orpc.saas.plan.queryKey(), {
    saas: false,
    owners: [],
    pluginsManaged: false,
    aiManaged: false,
    aiLocked: false,
    organizationStatus: 'suspended',
    closedReason: 'Unpaid',
    plugins: [],
    checkedAt: null,
  });
  client.setQueryData(orpc.extensions.slots.queryKey(), {
    store: null,
    marketplace: [],
    plugin: [],
    billing: null,
    credits: null,
    contactHost,
  });
  client.setQueryData(personQuery.queryKey, { ...PERSON, contactHost, deleted });

  const container = document.createElement('div');

  document.body.append(container);
  root = createRoot(container);

  await act(async () =>
    root?.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          WorkspacesContext,
          {
            value: {
              personal: true,
              scoped: true,
              homeOrgId: 'lake',
              organizations: [current],
              current,
            },
          },
          createElement(
            MemoryRouter,
            null,
            createElement(Fragment, null, screen, createElement(Toaster)),
          ),
        ),
      ),
    ),
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
};

const field = () => document.querySelector('textarea');

const sends = () => host.asked.filter(({ method }) => method === 'POST');

const gone = (name: string, restorable: boolean) => ({
  orgId: name.toLowerCase(),
  name,
  logoUrl: null,
  owned: {
    timezone: 'Asia/Ulaanbaatar',
    deletedAt: '2027-01-01T08:00:00.000Z',
    purgeAt: '2027-01-31T08:00:00.000Z',
    deletedBy: restorable ? 'Nara' : null,
    restorable,
    reason: restorable ? null : 'Spam',
    signIn: null,
  },
});

beforeAll(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18nReady;
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  Object.assign(host, { appeal: null, status: 200, asked: [] });
});

const stub = () => {
  vi.stubGlobal('fetch', answer);
  vi.stubGlobal('EventSource', SilentStream);
  vi.stubGlobal('BroadcastChannel', undefined);
};

describe('writing to whoever runs the server', { timeout: 30_000 }, () => {
  it('sends an owner’s message from the closed page, and then shows it was sent', async () => {
    stub();
    await show(createElement(ClosedWorkspace));

    await click('Contact support');
    await type(field(), 'Hi');
    expect(button('Send')?.disabled).toBe(true);
    await type(field(), '  We paid on Monday.  ');
    await submit(field());

    await vi.waitFor(() => expect(button('Request sent')).toBeDefined());
    expect(sends()).toEqual([
      {
        method: 'POST',
        url: '/core/v1/x/host/appeal',
        org: 'lake',
        body: { orgId: 'lake', message: 'We paid on Monday.' },
      },
    ]);
    expect(field()).toBeNull();

    // What they sent, and only a changed one goes again.
    await click('Request sent');
    expect(field()?.value).toBe('We paid on Monday.');
    expect(button('Send update')?.disabled).toBe(true);
  });

  it('says to try later when they wrote a moment ago', async () => {
    stub();
    host.appeal = { message: 'We paid.', at: Date.parse('2027-01-02T03:04:05Z') };
    host.status = 429;
    await show(createElement(ClosedWorkspace));

    await click('Request sent');
    await type(field(), 'We paid on Monday.');
    await submit(field());

    await vi.waitFor(() => expect(text()).toContain('Try again in a few minutes'));
    expect(field()?.value).toBe('We paid on Monday.');
  });

  it('is for owners, where the server takes messages', async () => {
    stub();
    await show(createElement(ClosedWorkspace), { owner: false });
    expect(button('Contact support')).toBeUndefined();

    act(() => root?.unmount());
    await show(createElement(ClosedWorkspace), { contactHost: null });
    expect(button('Contact support')).toBeUndefined();
    expect(host.asked).toEqual([]);
  });

  it('is there for one the server deleted, asked as the person', async () => {
    stub();
    await show(createElement(DeletedWorkspaces), {
      deleted: [gone('Meadow', false), gone('Pond', true)],
    });

    await click('Contact support');
    expect(
      [...document.querySelectorAll('button')].filter(
        (one) => one.textContent === 'Contact support',
      ),
    ).toHaveLength(1);
    await type(field(), 'Please look again.');
    await submit(field());

    await vi.waitFor(() => expect(button('Request sent')).toBeDefined());
    expect(host.asked.map(({ org }) => org)).toEqual([null, null]);
    expect(sends()[0]?.body).toEqual({ orgId: 'meadow', message: 'Please look again.' });
  });
});
