import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { memberCookie } from '~/http/memberCookies';
import { PLUGIN_TOKEN } from '~/http/pluginToken';
import { signAccessToken } from '~/http/session';
import { WORKSPACES_COOKIE, WORKSPACES_TOKEN } from '~/http/workspacesCookie';
import { generateKeyPairSync } from '~/lib/crypto';
import { signJwt } from '~/lib/signing';
import { coreFor, type RouteSettings } from '~/worker/route';

const OURS = 'acmeOrg0000000001';
const NOT_OURS = 'otherOrg000000001';

const cookie = (orgs: string[]) =>
  signJwt({ orgs }, { ...WORKSPACES_TOKEN, subject: 'pat', expiresInSeconds: 60 });

const pem = () =>
  generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    format: 'pem',
    type: 'pkcs8',
  });

const settings: RouteSettings = {
  jwtSecrets: [config.auth.jwtSecret],
  signingKeys: [config.auth.signingKey ?? ''],
  oldUrls: ['https://{subdomain}.old.example'],
};

const destination = (
  headers: Record<string, string>,
  { path = '', ...changed }: Partial<RouteSettings> & { path?: string } = {},
) =>
  coreFor(new Request(new URL(path, 'https://erxes.example/core/v1/auth/me'), { headers }), {
    ...settings,
    ...changed,
  });

const coreOf = async (...call: Parameters<typeof destination>) => (await destination(...call)).role;

const person = async (headers: Record<string, string> = {}) => ({
  cookie: `${WORKSPACES_COOKIE}=${await cookie([OURS])}`,
  ...headers,
});

/** The headers of a call the page at `referer` makes. */
const personAt = (referer: string, headers: Record<string, string> = {}) =>
  person({ 'x-forwarded-host': 'erxes.example', referer, ...headers });

const ours = () => signAccessToken('member1', OURS);

/** The cookies of a browser signed in to both, each with its member's password. */
const both = async () =>
  `${memberCookie(OURS)}=${await ours()}; ${memberCookie(NOT_OURS)}=${await signAccessToken('member2', NOT_OURS)}`;

const strangerAt = (name: string, ip: string) =>
  coreOf({ 'x-forwarded-host': `${name}.old.example`, 'x-forwarded-for': ip });

/** Which core a signed-in person's call reaches. */
describe('the core a person’s call goes to', () => {
  it('is the named workspace’s, in a header or in the address', async () => {
    expect(await coreOf(await person({ 'x-erxes-org': OURS }))).toBe(`org:${OURS}`);
    expect(await coreOf(await person(), { path: `?erxesOrg=${OURS}` })).toBe(`org:${OURS}`);
  });

  it('is the one of the page the call comes from, when it names none', async () => {
    const page = `/o/${OURS}/sales/deals`;

    expect(await coreOf(await personAt(`https://erxes.example${page}`))).toBe(`org:${OURS}`);
    // A proxy may leave the port out.
    expect(await coreOf(await personAt(`https://erxes.example:8443${page}`))).toBe(`org:${OURS}`);
    expect(await coreOf(await personAt('https://erxes.example/profile'))).toMatch(/^public:/);
    expect(await coreOf(await personAt(`https://elsewhere.example${page}`))).toMatch(/^public:/);
    expect(
      await coreOf(await personAt(`https://erxes.example${page}`, { 'x-erxes-org': NOT_OURS })),
    ).toMatch(/^public:/);
  });

  // A workspace's core hears nothing of the others (`liveRelay.ts`).
  it('is a public one for what the person asks as themselves, whatever the page', async () => {
    const headers = await personAt(`https://erxes.example/o/${OURS}/inbox`);

    expect(await coreOf(headers, { path: '/core/v1/personal/stream' })).toMatch(/^public:/);
    expect(await coreOf(headers, { path: '/core/v1/x/marketplace/front' })).toMatch(/^public:/);
  });

  it('is a public one for a workspace the cookie does not have, or none', async () => {
    expect(await coreOf(await person({ 'x-erxes-org': NOT_OURS }))).toMatch(/^public:/);
    expect(await coreOf(await person())).toMatch(/^public:/);
  });

  it('is its organisation’s for a plugin’s token, if core signed it', async () => {
    const token = await signJwt(
      { org: OURS, scope: '' },
      { ...PLUGIN_TOKEN, subject: 'hr', expiresInSeconds: 60 },
    );

    const headers = await person({ authorization: `Bearer ${token}` });

    expect(await destination(headers)).toEqual({ role: `org:${OURS}`, isPlugin: true });
    expect(await coreOf(headers, { signingKeys: [pem()] })).toMatch(/^public:/);
    // A key replaced since: what it signed still names its organisation.
    expect(await coreOf(headers, { signingKeys: [pem(), ...settings.signingKeys] })).toBe(
      `org:${OURS}`,
    );
  });

  it('is a public one for a cookie another key signed', async () => {
    const headers = await person({ 'x-erxes-org': OURS });

    expect(await coreOf(headers, { signingKeys: [pem()] })).toMatch(/^public:/);
    expect(await coreOf(headers, { signingKeys: [pem(), ...settings.signingKeys] })).toBe(
      `org:${OURS}`,
    );
  });
});

/** Which core the call of a browser with members' own sessions reaches. */
describe('the core a member’s call goes to', () => {
  it('is the named workspace’s, whichever other sessions the browser has', async () => {
    expect(await coreOf({ cookie: await both(), 'x-erxes-org': OURS })).toBe(`org:${OURS}`);
    expect(await coreOf({ cookie: await both(), 'x-erxes-org': NOT_OURS })).toBe(`org:${NOT_OURS}`);
    expect(await coreOf({ cookie: await both() })).toMatch(/^org:/);

    const fromPageOf = async (org: string) =>
      coreOf({
        cookie: await both(),
        'x-forwarded-host': 'erxes.example',
        referer: `https://erxes.example/o/${org}/sales`,
      });

    expect(await fromPageOf(OURS)).toBe(`org:${OURS}`);
    expect(await fromPageOf(NOT_OURS)).toBe(`org:${NOT_OURS}`);
    // A page of none is the person's, when the browser has their account too.
    expect(
      await coreOf({ cookie: `${await both()}; ${WORKSPACES_COOKIE}=${await cookie([OURS])}` }),
    ).toMatch(/^public:/);
  });

  it('is never another workspace’s, whatever a cookie is called', async () => {
    const headers = { cookie: `${memberCookie(NOT_OURS)}=${await ours()}` };

    expect(await coreOf({ ...headers, 'x-erxes-org': NOT_OURS })).toMatch(/^public:/);
    expect(await coreOf({ ...headers, 'x-erxes-org': OURS })).toMatch(/^public:/);
  });

  it('is its workspace’s for a session a retired secret signed', async () => {
    const headers = { cookie: `erxes_session=${await ours()}` };

    expect(await coreOf(headers, { jwtSecrets: ['another-secret'] })).toMatch(/^public:/);
    expect(await coreOf(headers, { jwtSecrets: ['another-secret', config.auth.jwtSecret] })).toBe(
      `org:${OURS}`,
    );
  });

  it('is one public core for all strangers at a workspace’s old address', async () => {
    const cores = await Promise.all(
      ['1.1.1.1', '1.1.1.2', '1.1.1.3'].map((ip) => strangerAt('acme', ip)),
    );

    expect(new Set(cores).size).toBe(1);
    expect(cores[0]).toMatch(/^public:/);
  });
});
