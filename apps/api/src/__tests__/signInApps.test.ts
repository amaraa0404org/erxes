import { exportJWK, generateKeyPair } from 'jose';
import { describe, expect, it } from 'vite-plus/test';
import { signInApps } from '~/envFields';

const { publicKey } = await generateKeyPair('ES256');
const { x, y } = await exportJWK(publicKey);

const withKey = (key: { x?: string; y?: string }) =>
  signInApps.safeParse(
    JSON.stringify({
      portal: {
        callbacks: ['https://portal.example.test/done'],
        key: { kty: 'EC', crv: 'P-256', ...key },
      },
    }),
  );

describe('SIGN_IN_APPS', () => {
  it('takes a site with its public key', () => {
    expect(withKey({ x, y }).data).toMatchObject({ portal: { key: { x, y } } });
  });

  it.each<[string, { x?: string; y?: string }]>([
    ['cut short', { x, y: 'EC' }],
    ["another key's half", { x: y, y: x }],
    ['missing', { x }],
  ])('refuses a key that is %s, before any site calls with it', (_, key) => {
    const read = withKey(key);

    expect(read.success).toBe(false);
    expect(read.error?.issues[0]?.message).toContain('a real P-256 public key');
  });
});
