import { once } from 'node:events';
import { get, IncomingMessage } from 'node:http';
import { accounts } from '@erxes/core-db';
import type { Extension, ExtensionTools, Visitor } from '@erxes/extension';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { extensionTools } from '~/extensions/tools';
import { useExtensions } from '~/extensions/extensions';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { READ_CONTACTS } from './apiKeySupport';
import { adminDb, useTestDatabase } from './db';
import { HR_SECRET } from './plugin';
import { useWorkspaces } from './workspaces.fixture';

const Seen = z.object({
  url: z.string(),
  method: z.string(),
  headers: z.record(z.string(), z.string()),
  body: z.string(),
  visitor: z.unknown(),
});

/** What the extension got, sent back. */
const echo = async (request: Request, visitor?: Visitor) =>
  Response.json(
    {
      url: request.url,
      method: request.method,
      headers: Object.fromEntries(request.headers),
      body: await request.text(),
      visitor: visitor ?? null,
    },
    { status: 202, headers: { 'x-from': 'desk' } },
  );

const WEB = { manifestUrl: 'https://desk.test/mf-manifest.json', remote: 'desk_ui' };
const read = async () => ({ plugins: [] });
const TITLE = { en: 'Console', mn: 'Удирдлага' };
const module = (name: string) => ({ extension: 'desk', ...WEB, module: name });

const desk: Extension = {
  name: 'desk',
  fetch: echo,
  publicFetch: (request) => echo(request),
  web: {
    ...WEB,
    store: './Store',
    marketplace: './Plans',
    plugin: './PluginPlans',
    billing: './Billing',
    credits: './Credits',
    pages: [
      {
        path: 'console',
        title: TITLE,
        module: './Console',
        visible: ({ email }) => email === 'pat@acme.mn',
      },
      { path: 'hidden', title: TITLE, module: './Hidden', visible: () => false },
    ],
  },
};

/** Asks as a browser does. `fetch` sets Sec-Fetch-Mode itself, so this one is node's own. */
const openAs = async (mode: string, address: string) => {
  const request = get(address, { headers: { 'sec-fetch-mode': mode } });

  const [response] = z
    .tuple([z.instanceof(IncomingMessage)])
    .parse(await once(request, 'response'));

  response.resume();

  return response;
};

/** Pat's account: the only one there is. */
const accountOf = async () => (await adminDb().select().from(accounts))[0]?.id;

describe('what an extension adds to erxes', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();

  beforeEach(() => useExtensions([desk]));
  afterEach(() => useExtensions([]));

  const call = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(t.server.url(`/core/v1/x/${path}`), init);

    return { response, seen: Seen.safeParse(await response.clone().json()).data };
  };

  const statusOf = async (path: string, init?: RequestInit) =>
    (await call(path, init)).response.status;

  const signedIn = (cookie: string, org?: string) => ({
    origin: t.server.url(''),
    cookie,
    ...(org ? { 'x-erxes-org': org } : {}),
  });

  it('answers a member at its own address, and says who they are', async () => {
    const pat = await t.patEverywhere();

    const { response, seen } = await call('desk/seats/buy?count=2', {
      method: 'POST',
      headers: { ...signedIn(pat.cookie(), t.ids.acme), 'content-type': 'text/plain' },
      body: 'three',
    });

    expect(response.status).toBe(202);
    expect(response.headers.get('x-from')).toBe('desk');
    expect(seen).toMatchObject({ method: 'POST', body: 'three' });
    expect(new URL(seen?.url ?? '')).toMatchObject({ pathname: '/seats/buy', search: '?count=2' });
    expect(seen?.headers).toMatchObject({ 'content-type': 'text/plain' });
    // What signs the person in stays with core.
    expect(Object.keys(seen?.headers ?? {})).not.toEqual(expect.arrayContaining(['cookie']));
    expect(seen?.visitor).toEqual({
      accountId: await accountOf(),
      email: 'pat@acme.mn',
      fullName: null,
      workspace: {
        orgId: t.ids.acme,
        name: 'Acme',
        memberEmail: 'pat@acme.mn',
        userId: t.ids.patAcme,
        owner: true,
        managesPlugins: true,
        support: false,
        seats: 1,
      },
    });

    const inGlobex = await call('desk', { headers: signedIn(pat.cookie(), t.ids.globex) });

    expect(inGlobex.seen?.visitor).toMatchObject({
      workspace: { userId: t.ids.patGlobex, owner: false, managesPlugins: false, seats: 2 },
    });
  });

  it('answers a person outside any workspace, and never for one they are not in', async () => {
    const pat = await t.pat();
    const headers = signedIn(pat.cookie());

    const person = {
      accountId: await accountOf(),
      email: 'pat@acme.mn',
      fullName: null,
      workspace: null,
    };

    expect((await call('desk', { headers })).seen?.visitor).toEqual(person);
    // Also from a workspace's page: naming none says that they ask as themselves.
    expect(
      (await call('desk', { headers: { ...headers, referer: t.server.url(`/o/${t.ids.acme}/`) } }))
        .seen?.visitor,
    ).toEqual(person);
    expect(await statusOf('desk', { headers: signedIn(pat.cookie(), t.ids.initech) })).toBe(403);
  });

  it('has someone signed out who opened an address sign in, and brings them back', async () => {
    const page = await openAs('navigate', t.server.url('/core/v1/x/desk/seats?count=2'));

    expect(page.statusCode).toBe(302);
    expect(page.headers.location).toBe(
      `/sign-in?next=${encodeURIComponent('/core/v1/x/desk/seats?count=2')}`,
    );
    // A script's request is told, not sent on.
    expect((await openAs('cors', t.server.url('/core/v1/x/desk/seats?count=2'))).statusCode).toBe(
      401,
    );
  });

  it('refuses strangers, other sites, API keys and plugins', async () => {
    const pat = await t.pat();

    const { key } = await pat
      .inOrg(t.ids.acme)
      .apiKeys.create({ ...READ_CONTACTS, name: 'Site', lifetimeDays: 90 });

    await pat.inOrg(t.ids.acme).plugins.install({ name: 'hr' });

    const plugin = await t.server.pluginToken(HR_SECRET, t.ids.acme);

    expect(await statusOf('desk')).toBe(401);
    expect(
      await statusOf('desk/pay', {
        method: 'POST',
        headers: { ...signedIn(pat.cookie(), t.ids.acme), origin: 'https://evil.test' },
      }),
    ).toBe(403);
    expect(await statusOf('desk', { headers: t.server.headers(key) })).toBe(403);
    expect(await statusOf('desk', { headers: t.server.headers(plugin) })).toBe(403);
    expect(await statusOf('nobody', { headers: signedIn(pat.cookie()) })).toBe(404);
  });

  it('stays open to the members of a closed workspace', async () => {
    const pat = await t.pat();

    await allWorkspaces.setStatus(t.ids.acme, 'suspended', { reason: 'Unpaid' });

    try {
      const headers = signedIn(pat.cookie(), t.ids.acme);

      expect(await statusOf('desk', { headers })).toBe(202);
      await expect(pat.inOrg(t.ids.acme).customers.list({})).rejects.toMatchObject({
        code: 'ORGANIZATION_DISABLED',
      });
    } finally {
      await allWorkspaces.setStatus(t.ids.acme, 'active');
    }
  });

  it('takes owners’ messages from a closed workspace, and about a removed one', async () => {
    useExtensions([{ ...desk, workspaces: { contact: true } }]);
    const pat = await t.pat();
    const slots = () => pat.inOrg(t.ids.acme).extensions.slots({});

    expect(await slots()).toMatchObject({ contactHost: 'desk' });
    expect(await pat.api.personal.get({})).toMatchObject({ contactHost: 'desk' });

    await allWorkspaces.remove(t.ids.acme);

    try {
      // Their workspace can't be named any more: they ask as themselves.
      const { seen } = await call('desk/appeal', {
        method: 'POST',
        headers: signedIn(pat.cookie()),
        body: '{}',
      });

      expect(seen?.visitor).toMatchObject({ accountId: await accountOf(), workspace: null });
      expect(await statusOf('desk/appeal', { headers: signedIn(pat.cookie(), t.ids.acme) })).toBe(
        403,
      );
    } finally {
      await allWorkspaces.restore(t.ids.acme);
    }

    // One with nowhere to send them.
    useExtensions([{ name: 'desk', workspaces: { contact: true } }]);
    expect(await slots()).toMatchObject({ contactHost: null });
  });

  it('takes calls from anyone at its public address, unread', async () => {
    const { response, seen } = await call('desk/public/stripe?live=1', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': 't=1,v1=abc' },
      body: '{ "id":  "evt_1" }',
    });

    expect(response.status).toBe(202);
    // A signature is over the bytes as they came.
    expect(seen).toMatchObject({
      body: '{ "id":  "evt_1" }',
      headers: { 'stripe-signature': 't=1,v1=abc' },
      visitor: null,
    });
    expect(new URL(seen?.url ?? '')).toMatchObject({ pathname: '/stripe', search: '?live=1' });

    useExtensions([{ name: 'desk' }]);
    expect(await statusOf('desk/public/stripe')).toBe(404);
  });

  it('shows its components where they belong, and server pages only to whom it lets', async () => {
    const pat = await t.pat();

    expect(await pat.inOrg(t.ids.acme).extensions.slots({})).toEqual({
      store: module('./Store'),
      marketplace: [module('./Plans')],
      plugin: [module('./PluginPlans')],
      billing: module('./Billing'),
      credits: module('./Credits'),
      contactHost: null,
    });
    expect(await pat.api.personal.get({})).toMatchObject({
      billingEnabled: true,
      serverPages: [{ ...module('./Console'), path: 'console', title: TITLE }],
    });

    useExtensions([]);
    expect(await pat.api.personal.get({})).toMatchObject({
      billingEnabled: false,
      serverPages: [],
    });
  });

  it('tells what plugins cost, and nothing while it cannot', async () => {
    const pat = (await t.pat()).inOrg(t.ids.acme);
    const price = { code: 'hr', amount: 19, currency: 'USD' };

    expect(await pat.extensions.prices({})).toEqual({ data: [] });

    useExtensions([{ ...desk, plans: { read, prices: async () => [price] } }]);
    expect(await pat.extensions.prices({})).toEqual({ data: [price] });

    useExtensions([{ ...desk, plans: { read, prices: () => Promise.reject(new Error('down')) } }]);
    expect(await pat.extensions.prices({})).toEqual({ data: [] });
  });

  it('keeps values of its own, apart from other extensions', async () => {
    const tools: ExtensionTools = extensionTools;
    const store = tools.store('desk');

    await store.set('tenant:b', { plan: 'pro' });
    await store.set('tenant:a', 1);
    await store.set('tenant:a', 2);
    await store.set('other', true);

    expect(await store.get('tenant:a')).toBe(2);
    expect(await store.list('tenant:')).toEqual([
      { key: 'tenant:a', value: 2 },
      { key: 'tenant:b', value: { plan: 'pro' } },
    ]);
    expect(await tools.store('billing').get('tenant:a')).toBeUndefined();

    await store.delete('tenant:a');
    expect(await store.get('tenant:a')).toBeUndefined();
  });

  it('is refused at startup when names clash or two extensions decide plans', () => {
    const plans = { read: async () => ({ plugins: [] }) };

    expect(() => useExtensions([{ name: 'Desk' }])).toThrow(/extension "Desk"/);
    expect(() => useExtensions([desk, desk])).toThrow(/extension "desk"/);
    expect(() =>
      useExtensions([
        { name: 'a', plans },
        { name: 'b', plans },
      ]),
    ).toThrow(/a and b both decide plans/);
  });
});
