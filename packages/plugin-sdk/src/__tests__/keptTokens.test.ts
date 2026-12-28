import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { keptTokens } from '../lib/keptTokens';

const HOUR_MS = 60 * 60_000;

/** A core that issues tokens, slowly when the test says so. */
const issuer = () => {
  const issued: string[] = [];
  const kept = keptTokens<{ token: string; endsAt: number }>(({ endsAt }) => endsAt, 60_000);

  const issue = async () => {
    const token = `token-${issued.length + 1}`;

    issued.push(token);

    return { token, endsAt: Date.now() + HOUR_MS };
  };

  return {
    issued,
    get: async (refused?: string, ask = issue) => (await kept('acme', ask, refused)).token,
  };
};

describe('the tokens a plugin keeps', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('are asked for once by calls that need one at the same time', async () => {
    const { issued, get } = issuer();

    expect(await Promise.all([get(), get(), get()])).toEqual(['token-1', 'token-1', 'token-1']);
    expect(await Promise.all([get('token-1'), get('token-1')])).toEqual(['token-2', 'token-2']);
    expect(issued).toHaveLength(2);
  });

  it('are asked for again after a request that failed', async () => {
    const { get } = issuer();

    await expect(get(undefined, () => Promise.reject(new Error('no core')))).rejects.toThrow(
      'no core',
    );
    expect(await get()).toBe('token-1');
  });

  it('are not waited for by another call on Cloudflare Workers', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });

    const { issued, get } = issuer();

    // The call that asked first was cut off: what it began never ends.
    void get(undefined, () => new Promise(() => undefined));

    expect(await get()).toBe('token-1');
    expect(await get()).toBe('token-1');
    expect(issued).toHaveLength(1);
  });
});
