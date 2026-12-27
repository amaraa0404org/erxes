import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { PLUGIN_TOKEN } from '~/http/pluginToken';
import { WORKSPACES_COOKIE, WORKSPACES_TOKEN } from '~/http/workspacesCookie';
import { generateKeyPairSync } from '~/lib/crypto';
import { signJwt } from '~/lib/signing';
import { coreFor } from '~/worker/route';

const OURS = 'acmeOrg0000000001';
const NOT_OURS = 'otherOrg000000001';

const cookie = (orgs: string[]) =>
  signJwt({ orgs }, { ...WORKSPACES_TOKEN, subject: 'pat', expiresInSeconds: 60 });

const pem = () =>
  generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    format: 'pem',
    type: 'pkcs8',
  });

/** Which core a signed-in person's call reaches. */
describe('the core a person’s call goes to', () => {
  const signingKey = config.auth.signingKey ?? '';

  const destinationOf = async (headers: Record<string, string>, path = '', key = signingKey) =>
    coreFor(
      new Request(`https://erxes.example/core/v1/auth/me${path}`, {
        headers: { cookie: `${WORKSPACES_COOKIE}=${await cookie([OURS])}`, ...headers },
      }),
      { jwtSecret: config.auth.jwtSecret, signingKey: key },
    );

  const coreOf = async (...call: Parameters<typeof destinationOf>) =>
    (await destinationOf(...call)).role;

  it('is the named workspace’s, in a header or in the address', async () => {
    expect(await coreOf({ 'x-erxes-org': OURS })).toBe(`org:${OURS}`);
    expect(await coreOf({}, `?erxesOrg=${OURS}`)).toBe(`org:${OURS}`);
  });

  it('is a public one for a workspace the cookie does not have, or none', async () => {
    expect(await coreOf({ 'x-erxes-org': NOT_OURS })).toMatch(/^public:/);
    expect(await coreOf({})).toMatch(/^public:/);
  });

  it('is its organisation’s for a plugin’s token, if core signed it', async () => {
    const token = await signJwt(
      { org: OURS, scope: '' },
      { ...PLUGIN_TOKEN, subject: 'hr', expiresInSeconds: 60 },
    );

    const authorization = `Bearer ${token}`;

    expect(await destinationOf({ authorization })).toEqual({ role: `org:${OURS}`, isPlugin: true });
    expect(await coreOf({ authorization }, '', pem())).toMatch(/^public:/);
  });

  it('is a public one for a cookie another key signed', async () => {
    expect(await coreOf({ 'x-erxes-org': OURS }, '', pem())).toMatch(/^public:/);
  });
});
