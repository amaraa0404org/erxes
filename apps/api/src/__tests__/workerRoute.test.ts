import { describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { ACCOUNT_TOKEN } from '~/http/accountToken';
import { generateKeyPairSync } from '~/lib/crypto';
import { signJwt } from '~/lib/signing';
import { coreFor } from '~/worker/route';

const OURS = 'acmeOrg0000000001';
const NOT_OURS = 'otherOrg000000001';

const cookie = (orgs: string[]) =>
  signJwt(
    { sv: 1, sid: 's1', auth_time: 1, method: null, orgs },
    { ...ACCOUNT_TOKEN, subject: 'pat', expiresInSeconds: 60 },
  );

const pem = () =>
  generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
    format: 'pem',
    type: 'pkcs8',
  });

/** Which core a signed-in person's call reaches. */
describe('the core a person’s call goes to', () => {
  const signingKey = config.auth.signingKey ?? '';

  const coreOf = async (headers: Record<string, string>, path = '', key = signingKey) =>
    coreFor(
      new Request(`https://erxes.example/core/v1/auth/me${path}`, {
        headers: { cookie: `erxes_session=${await cookie([OURS])}`, ...headers },
      }),
      { jwtSecret: config.auth.jwtSecret, signingKey: key },
    );

  it('is the named workspace’s, in a header or in the address', async () => {
    expect(await coreOf({ 'x-erxes-org': OURS })).toBe(`org:${OURS}`);
    expect(await coreOf({}, `?erxesOrg=${OURS}`)).toBe(`org:${OURS}`);
  });

  it('is a public one for a workspace the cookie does not have, or none', async () => {
    expect(await coreOf({ 'x-erxes-org': NOT_OURS })).toMatch(/^public:/);
    expect(await coreOf({})).toMatch(/^public:/);
  });

  it('is a public one for a cookie another key signed', async () => {
    expect(await coreOf({ 'x-erxes-org': OURS }, '', pem())).toMatch(/^public:/);
  });
});
