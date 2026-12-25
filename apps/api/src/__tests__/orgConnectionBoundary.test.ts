import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { config } from '~/config';
import { SESSION_COOKIE } from '~/http/readCookies';
import { action, forCustomer } from './automations.fixture';
import { useTestDatabase } from './db';
import { fakeGateway, urlOf } from './fakeGateway';
import { useTwoOrgs } from './support';

const GITHUB = 'https://api.github.com';

const INSTALLATION = 4402;

const APP_TOKEN = 'ghs_installation_acme';

const MEMBER_TOKEN = 'ghp_member_legacy';

/**
 * CORE_MULTI_ORG: an organisation's integrations hold, use and make its own connections only. A
 * member's personal connection made before stays in place for the move to Profile.
 */
describe('Organisation integrations under CORE_MULTI_ORG', { timeout: 300_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const multiOrg = config.auth.multiOrg;

  const github = fakeGateway([
    ['POST https://github.com/login/oauth/access_token', { access_token: 'ghu_owner' }],
    [
      `GET ${GITHUB}/user/installations`,
      { installations: [{ id: INSTALLATION, account: { login: 'acme', avatar_url: null } }] },
    ],
    [
      `POST ${GITHUB}/app/installations/${INSTALLATION}/access_tokens`,
      { token: APP_TOKEN, expires_at: '2099-01-01T00:00:00Z' },
    ],
    [
      `GET ${GITHUB}/installation/repositories`,
      { repositories: [{ name: 'shop', owner: { login: 'acme' } }] },
    ],
    [`GET ${GITHUB}/user/repos`, [{ name: 'notes', owner: { login: 'dana' } }]],
    [`GET ${GITHUB}/user`, { login: 'dana' }],
  ]);

  const memberTokenUses = () =>
    github.calls.filter((call) => call.auth === `Bearer ${MEMBER_TOKEN}`).length;

  const signedIn = async () => {
    const { url } = await t.owner().githubApp.signIn();
    const state = new URL(url).searchParams.get('state') ?? '';

    const back = await fetch(
      t.url(`/core/v1/integrations/github/app/callback?code=gh-code&state=${state}`),
      { redirect: 'manual', headers: { cookie: `${SESSION_COOKIE}=${await t.token()}` } },
    );

    return new URL(back.headers.get('location') ?? '', 'http://x').searchParams.get('github') ?? '';
  };

  let orgId = '';
  let personalId = '';

  beforeAll(async () => {
    const realFetch = globalThis.fetch;

    vi.stubGlobal('fetch', (input: string | URL | Request, init?: RequestInit) => {
      const url = urlOf(input);

      return url.startsWith(`${GITHUB}/`) || url.startsWith('https://github.com/')
        ? github.fetch(input, init)
        : realFetch(input, init);
    });

    config.auth.multiOrg = false;

    orgId = (
      await t.owner().githubApp.connect({ ticket: await signedIn(), installationId: INSTALLATION })
    ).id;

    personalId = (
      await t.member().integrations.connect({
        key: 'github',
        name: 'legacy',
        scope: 'personal',
        keys: { accessToken: MEMBER_TOKEN },
      })
    ).id;

    config.auth.multiOrg = true;
  });

  afterAll(() => {
    config.auth.multiOrg = multiOrg;
    vi.unstubAllGlobals();
  });

  it('lists the organisation’s connections only and offers no personal scope', async () => {
    const connections = await t.owner().integrations.connections({ key: 'github' });
    const tile = (await t.owner().integrations.list()).data.find((item) => item.key === 'github');

    expect(connections.data.map((connection) => connection.id)).toEqual([orgId]);
    expect(tile?.scopes).toEqual(['org']);
    await expect(t.member().integrations.connections({ key: 'github' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });

  it('refuses to make a personal connection on the organisation’s routes', async () => {
    await expect(
      t.member().integrations.connect({
        key: 'github',
        name: 'mine',
        scope: 'personal',
        keys: { accessToken: 'ghp_new' },
      }),
    ).rejects.toMatchObject({ status: 403, code: 'NOT_ALLOWED' });
    await expect(
      t.owner().integrations.authorize({ key: 'googlesheets', scope: 'personal' }),
    ).rejects.toMatchObject({ status: 403, code: 'NOT_ALLOWED' });
  });

  it('runs on the organisation’s connection, never a member’s, and names the reconnect', async () => {
    const before = memberTokenUses();
    const own = await t.owner().integrations.records({ key: 'github', recordType: 'owner' });

    const refused = t
      .owner()
      .integrations.records({ key: 'github', recordType: 'owner', connection: personalId });

    expect(own.data).toEqual([{ value: 'acme', label: 'acme' }]);
    await expect(refused).rejects.toMatchObject({
      status: 409,
      code: 'NOT_CONNECTED',
      message: expect.stringContaining("member's personal GitHub connection") as unknown,
    });
    await expect(refused).rejects.not.toMatchObject({
      message: expect.stringMatching(/ghp_|dana|legacy/) as unknown,
    });
    expect(memberTokenUses()).toBe(before);
  });

  it('refuses to turn on an automation whose step names a personal connection', async () => {
    const { id } = await t.owner().automations.create({
      name: 'Open an issue',
      definition: forCustomer('Bold', [
        action('issue', 'github.create_issue', {
          connection: personalId,
          owner: 'acme',
          repository: 'shop',
          title: 'Restock',
        }),
      ]),
    });

    await expect(t.owner().automations.activate({ id })).rejects.toMatchObject({
      code: 'INVALID_AUTOMATION',
      data: {
        problems: expect.arrayContaining([
          "Step issue uses a member's personal GitHub connection: connect GitHub for the workspace in Settings › Integrations and pick that connection",
        ]) as unknown,
      },
    });
  });

  it('cannot remove the personal connection, which works again with the flag off', async () => {
    await expect(
      t.member().integrations.remove({ key: 'github', id: personalId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    config.auth.multiOrg = false;

    try {
      const mine = await t.member().integrations.connections({ key: 'github' });
      const repos = await t.member().integrations.records({ key: 'github', recordType: 'owner' });

      expect(mine.data.map((connection) => connection.id)).toEqual([personalId]);
      expect(repos.data).toEqual([{ value: 'dana', label: 'dana' }]);
    } finally {
      config.auth.multiOrg = true;
    }
  });
});
