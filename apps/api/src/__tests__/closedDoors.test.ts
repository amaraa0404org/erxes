import { CORE_API_PREFIX } from '@erxes/core-contract';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { liveHub } from '~/modules/live/hub';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { action, forCustomer } from './automations.fixture';
import { audienceOf, emailsTo, linkIn, linkTo, say } from './broadcasts.fixture';
import { siteOrigin, useCustomers } from './customerAuth.fixture';
import { useTestDatabase } from './db';
import { of, openStream, startLive } from './liveStream';
import { pluginApi } from './pluginApi';
import { settle } from './settle';

const BROWSER = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

const pathOf = (url: string | null | undefined) => {
  const { pathname, search } = new URL(url ?? '');

  return `${pathname}${search}`;
};

interface Door {
  path: string;
  /** What it is asked with: a GET without it, and one a browser may open. */
  init?: RequestInit;
  /** What it answers while the workspace is open. */
  open: number;
}

/** What strangers, senders and customers get from a closed workspace, at each address it has. */
describe('the doors of a closed workspace', { timeout: 240_000 }, () => {
  useTestDatabase();

  const t = useCustomers();
  const doors: Record<string, Door> = {};
  const others: Record<string, Door> = {};
  let unsubscribe = '';
  let api: Awaited<ReturnType<typeof pluginApi>>;

  const ask = ({ path, init }: Door, headers: Record<string, string> = {}) =>
    fetch(t.url(path), {
      redirect: 'manual',
      ...init,
      headers: { ...Object.fromEntries(new Headers(init?.headers)), ...headers },
    });

  const statuses = async (asked: Record<string, Door>) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(asked).map(
          async ([name, door]) => [name, (await ask(door)).status] as const,
        ),
      ),
    );

  const expected = (asked: Record<string, Door>, status?: number) =>
    Object.fromEntries(
      Object.entries(asked).map(([name, { open }]) => [name, status ?? open] as const),
    );

  const automationDoor = async (client = t.owner()): Promise<Door> => {
    const { hookUrl } = await client.automations.create({
      name: 'Orders',
      definition: forCustomer('Nobody', [action('note', 'core.note.add', { body: 'hi' })]),
    });

    return { path: pathOf(hookUrl), init: json({ orderId: 'ord_1' }), open: 202 };
  };

  const integrationDoor = async (): Promise<Door> => {
    const channel = await t.owner().chat.create({ name: 'support' });

    const connection = await t.owner().integrations.connect({
      key: 'webhook',
      name: 'Mattermost',
      keys: { outgoingUrl: 'http://127.0.0.1:9/incoming' },
    });

    const bridge = await t.owner().chatBridges.create({
      channelId: channel.id,
      connectionId: connection.id,
      name: 'Mattermost',
    });

    return {
      path: pathOf(bridge.inboundUrl),
      init: json({ text: 'Hi', username: 'dana', id: 'mm-1' }),
      open: 200,
    };
  };

  const fileDoor = async (): Promise<Door> => {
    const png = Buffer.from('fake png bytes');

    const { file, upload } = await t.owner().files.createUpload({
      name: 'banner.png',
      contentType: 'image/png',
      size: png.length,
      public: true,
    });

    await fetch(t.url(upload.url), { method: 'PUT', headers: upload.headers, body: png });

    const { publicUrl } = await t.owner().files.complete({ id: file.id });

    return { path: publicUrl ?? '', open: 302 };
  };

  const broadcastDoors = async () => {
    await t.owner().customers.create({ primaryEmail: 'oyun@links.mn', code: 'links-1' });

    const { id } = await t.owner().broadcasts.create({
      name: 'links',
      channel: 'email',
      filter: audienceOf('links'),
      subject: 'Sale',
      content: say('See ', linkTo('the shop', 'https://shop.acme.mn/new')),
    });

    await t.owner().broadcasts.send({ id });
    await settle();

    const [copy] = emailsTo('oyun@links.mn');
    const click = /href="([^"]+\/click\?[^"]+)"/.exec(copy?.html ?? '')?.[1];

    unsubscribe = linkIn(copy?.text ?? '', 'Unsubscribe').pathname;

    return {
      'a short link': { path: pathOf(click?.replaceAll('&amp;', '&')), open: 302 },
      'the picture that counts opens': {
        path: unsubscribe.replace(/unsubscribe$/, 'open.gif'),
        open: 200,
      },
    };
  };

  beforeAll(async () => {
    api = await pluginApi(t.url(''));
    await t.client(await t.pluginToken()).plugins.registerManifest({
      title: 'Shop',
      version: '2',
      scopes: ['portals:write', 'notifications:write'],
      api: { url: api.url },
      publicPaths: ['/github/webhook'],
    });

    const origin = siteOrigin();
    const portal = { origin, 'x-portal-token': await t.tradeKey(t.keys.acme, origin) };
    const customer = await t.app().join('saraa@shop.mn');

    const report = await t
      .owner()
      .assistant.publishArtifact({ title: 'Sales', content: '<h1>Sales</h1>' });

    Object.assign(doors, {
      'an automation’s address': await automationDoor(),
      'an integration’s hook': await integrationDoor(),
      'a plugin’s public address': {
        path: `/core/v1/plugins/hr/public/${t.ids.org}/github/webhook`,
        init: json({ action: 'opened' }),
        open: 200,
      },
      'a public page': { path: report.url, open: 200 },
      'a public file': await fileDoor(),
      ...(await broadcastDoors()),
      'a portal’s key': {
        path: `${CORE_API_PREFIX}/portal-auth/token`,
        init: json({ key: t.keys.acme }, { origin }),
        open: 200,
      },
      'customers’ sign-in': {
        path: `${CORE_API_PREFIX}/portal/auth/methods`,
        init: { headers: portal },
        open: 200,
      },
      'a customer signed in before': {
        path: `${CORE_API_PREFIX}/portal/me`,
        init: { headers: { ...portal, authorization: `Bearer ${customer.accessToken}` } },
        open: 200,
      },
    } satisfies Record<string, Door>);

    Object.assign(others, {
      'an automation’s address': await automationDoor(t.other()),
      'a portal’s key': {
        path: `${CORE_API_PREFIX}/portal-auth/token`,
        init: json({ key: t.keys.globex }, { origin: siteOrigin('globex') }),
        open: 200,
      },
    } satisfies Record<string, Door>);
  });

  afterAll(() => api.close());

  const pause = () => allWorkspaces.setStatus(t.ids.org, 'suspended', { reason: 'Unpaid' });

  it('answers at each of them while it is open', async () => {
    expect(await statuses(doors)).toEqual(expected(doors));
  });

  it('paused: says to come back, takes nothing in, and leaves the others alone', async () => {
    const calls = api.publicCalls.length;

    await pause();
    expect(await statuses(doors)).toEqual(expected(doors, 503));
    expect(await statuses(others)).toEqual(expected(others));
    expect(api.publicCalls).toHaveLength(calls);

    const answers = await Promise.all(Object.values(doors).map((door) => ask(door)));

    expect(answers.map(({ headers }) => headers.get('retry-after'))).toEqual(
      answers.map(() => '3600'),
    );
    // Why it is closed is for its owners only.
    expect((await Promise.all(answers.map((answer) => answer.text()))).join()).not.toContain(
      'Unpaid',
    );
  });

  it('shows a person a page in their language, and a sender JSON', async () => {
    const pages = ['a public page', 'a public file', 'a short link'].map((name) => doors[name]);

    for (const door of pages) {
      if (!door) throw new Error('no such door');

      const mongolian = await ask(door, { ...BROWSER, 'accept-language': 'mn-MN,en;q=0.5' });

      expect(mongolian.status).toBe(503);
      expect(mongolian.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(mongolian.headers.get('cache-control')).toBe('no-store');
      expect(await mongolian.text()).toContain('Түр хаалттай байна');
      expect(await (await ask(door, BROWSER)).text()).toContain('Closed for now');
      expect(await (await ask(door)).json()).toMatchObject({ code: 'WORKSPACE_PAUSED' });
    }
  });

  it('lets a person say no to its emails all the same', async () => {
    expect((await fetch(t.url(unsubscribe))).status).toBe(200);
    expect((await fetch(t.url(unsubscribe), { method: 'POST' })).status).toBe(200);
  });

  it('answers a customer’s app with an error it knows', async () => {
    await expect(t.tradeKey(t.keys.acme, siteOrigin())).rejects.toMatchObject({
      status: 503,
      code: 'WORKSPACE_PAUSED',
      defined: true,
    });
  });

  it('deleted: gone, and as before once restored and open', async () => {
    await allWorkspaces.remove(t.ids.org);
    expect(await statuses(doors)).toEqual(expected(doors, 410));

    const report = doors['a public page'];

    expect(await (await ask(report ?? { path: '', open: 0 }, BROWSER)).text()).toContain(
      'This page is gone',
    );

    // Restored, it is still paused: whoever paused it opens it.
    await allWorkspaces.restore(t.ids.org);
    expect(await statuses(doors)).toEqual(expected(doors, 503));

    await allWorkspaces.setStatus(t.ids.org, 'active');
    expect(await statuses(doors)).toEqual(expected(doors));
  });

  it('ends its members’ open connections, and nobody else’s', async () => {
    await startLive();

    const streamOf = async (user: string, org: string) =>
      openStream(t.url(`${CORE_API_PREFIX}/stream`), t.headers(await t.token(user, org)));

    const mine = await streamOf(t.ids.owner, t.ids.org);
    const theirs = await streamOf(t.ids.otherOwner, t.ids.otherOrg);

    await Promise.all([mine.next('hello'), theirs.next('hello')]);
    await pause();
    await mine.ended;
    expect(of(mine.events, 'resync')).toHaveLength(1);
    expect(of(theirs.events, 'resync')).toEqual([]);
    expect((await streamOf(t.ids.owner, t.ids.org)).status).toBe(403);

    await theirs.close();
    await allWorkspaces.setStatus(t.ids.org, 'active');
    await liveHub().stop();
  });
});
