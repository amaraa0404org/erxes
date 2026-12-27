import { CORE_API_PREFIX } from '@erxes/core-contract';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { memberKey, SETUP } from './apiKeySupport';
import { passWhileClosed } from './closing.fixture';
import { useTestDatabase } from './db';
import { CONTACTS, orgApps } from './orgApps.fixture';
import { useTwoOrgs } from './support';

const PAUSED = { status: 503, code: 'WORKSPACE_PAUSED', retryAfter: '3600' };
const GONE = { status: 410, code: 'WORKSPACE_GONE', retryAfter: null };
const IN = { status: 200, code: undefined, retryAfter: null };

const Refusal = z.object({ code: z.string().optional() });
const RpcRefusal = z.object({ error: z.object({ data: Refusal }).optional() });

/** How a program is answered. */
const told = async (answer: Response) => ({
  status: answer.status,
  code: Refusal.parse(await answer.json()).code,
  retryAfter: answer.headers.get('retry-after'),
});

/** What programs that act as a member get from a closed workspace. */
describe('keys and connected apps of a closed workspace', { timeout: 240_000 }, () => {
  useTestDatabase();

  const two = useTwoOrgs();
  const apps = orgApps(two);
  /** Each program's own way in, by name: the path it asks and its token. */
  const programs: Record<string, { path: string; token: string }> = {};
  const others: typeof programs = {};
  let zapier: Awaited<ReturnType<typeof apps.makeApp>>;
  let claude: Awaited<ReturnType<typeof apps.registerApp>>;
  const renewals = { zapier: '', claude: '' };
  /** A code the member allowed just before the closing. */
  let unused: Record<string, string> = {};

  /** Both apps ask for a new token. */
  const renewed = () =>
    Promise.all([
      apps.renew(zapier, renewals.zapier).then(told),
      apps.renew(claude, renewals.claude).then(told),
    ]);

  const read = async ({ path, token }: { path: string; token: string }) => {
    const mcp = path === '/mcp';

    const answer = await fetch(two.url(`${CORE_API_PREFIX}${path}`), {
      headers: {
        authorization: `Bearer ${token}`,
        ...(mcp && {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        }),
      },
      ...(mcp && {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    });

    if (!mcp) return told(answer);

    return {
      status: answer.status,
      code: RpcRefusal.parse(await answer.json()).error?.data.code,
      retryAfter: answer.headers.get('retry-after'),
    };
  };

  const answers = async (asked: typeof programs) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(asked).map(async ([name, program]) => [name, await read(program)] as const),
      ),
    );

  const each = (asked: typeof programs, answer: typeof IN | typeof PAUSED | typeof GONE) =>
    Object.fromEntries(Object.keys(asked).map((name) => [name, answer]));

  beforeAll(async () => {
    const { key: regular } = await two.owner().apiKeys.create({ ...CONTACTS, name: 'Sync' });

    const { key: management } = await two
      .owner()
      .apiKeys.create({ ...SETUP, name: 'Setup', lifetimeDays: 30 });

    const { key: member } = await memberKey(two.ids.org, two.ids.owner);
    const { key: theirs } = await two.other().apiKeys.create({ ...CONTACTS, name: 'Sync' });

    zapier = await apps.makeApp();
    claude = await apps.registerApp();

    const { tokens: ofZapier } = await apps.connect(zapier, two.ids.owner);
    const { tokens: ofClaude } = await apps.connect(claude, two.ids.owner);

    unused = (await apps.allow(zapier, two.ids.owner)).form;
    renewals.zapier = ofZapier.refresh_token;
    renewals.claude = ofClaude.refresh_token;

    Object.assign(programs, {
      'a regular key': { path: '/customers', token: regular },
      'a management key': { path: '/users', token: management },
      'a member’s key': { path: '/customers', token: member },
      // A member still reads why it is closed; a program is told by the answer.
      'a member’s key asking for the plan': { path: '/plan', token: member },
      'a connected app': { path: '/customers', token: ofZapier.access_token },
      'an MCP client with a key': { path: '/mcp', token: regular },
      'an MCP client a member connected': { path: '/mcp', token: ofClaude.access_token },
      'who the member is, for an app': { path: '/oauth/userinfo', token: ofClaude.access_token },
    } satisfies typeof programs);
    Object.assign(others, {
      'a regular key': { path: '/customers', token: theirs },
      'an MCP client with a key': { path: '/mcp', token: theirs },
    } satisfies typeof programs);
  });

  it('lets each in while it is open', async () => {
    expect(await answers(programs)).toEqual(each(programs, IN));
  });

  it('paused: tells them to come back, and leaves the others alone', async () => {
    await allWorkspaces.setStatus(two.ids.org, 'suspended', { reason: 'Unpaid' });

    expect(await answers(programs)).toEqual(each(programs, PAUSED));
    expect(await answers(others)).toEqual(each(others, IN));
  });

  it('answers a typed client with an error it knows', async () => {
    await expect(
      two.client(programs['a regular key']?.token ?? '').customers.list({}),
    ).rejects.toMatchObject({ code: 'WORKSPACE_PAUSED', defined: true });
  });

  it('tells a person in the browser what their page lives on', async () => {
    await expect(two.owner().customers.list({})).rejects.toMatchObject({
      status: 403,
      code: 'ORGANIZATION_DISABLED',
    });
    await expect(two.owner().saas.plan({})).resolves.toMatchObject({ closedReason: 'Unpaid' });
  });

  it('shows a person who connects an app its closed page', async () => {
    const page = await apps.authorize(zapier, two.ids.owner, two.ids.org, 'none', {
      accept: 'text/html',
    });

    expect(page.status).toBe(503);
    expect(await page.text()).toContain('Closed for now');
  });

  it('gives a connected app no new token, and leaves its connection as it is', async () => {
    expect(await renewed()).toEqual([PAUSED, PAUSED]);
    expect(await told(await apps.token({ ...unused, client_secret: zapier.secret }))).toEqual(
      PAUSED,
    );
  });

  it('deleted: gone, and as before once restored and open', async () => {
    await allWorkspaces.remove(two.ids.org);
    expect(await answers(programs)).toEqual(each(programs, GONE));
    expect(await renewed()).toEqual([GONE, GONE]);
    // Longer than a connection lasts that isn't renewed.
    await passWhileClosed(two.ids.org, 40 * 24);

    await allWorkspaces.restore(two.ids.org);
    await allWorkspaces.setStatus(two.ids.org, 'active');
    expect(await answers(programs)).toEqual(each(programs, IN));
    expect(await renewed()).toEqual([IN, IN]);
  });
});
