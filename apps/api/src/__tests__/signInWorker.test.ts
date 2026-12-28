import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { createTestHarness, experimental_readRawConfig } from 'wrangler';
import { config } from '~/config';
import { useTestDatabase } from './db';
import { SIGN_IN_PASSWORD, TEST_SIGN_IN_ROLE } from './globalSetup';
import { verifyEmail } from './people';
import { hyperdriveTo } from './workerSettings';
import { PAT_ACME, useWorkspaces } from './workspaces.fixture';

const api = resolve(import.meta.dirname, '../..');

/** Asks who is signed in and goes before the answer. */
const leave = async (base: string) => {
  const left = new AbortController();
  const asked = fetch(`${base}/core/v1/personal/me`, { signal: left.signal });

  setTimeout(() => left.abort(), 5);
  await asked.catch(() => undefined);
};

/** The sign-in server in Cloudflare's own runtime (workerd), on this file's database. */
describe('the sign-in server on Cloudflare Workers', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useWorkspaces();
  const harness = createTestHarness();
  const started = { base: '', pages: '' };

  beforeAll(async () => {
    const raw = experimental_readRawConfig({
      config: resolve(api, 'wrangler.sign-in.jsonc'),
    }).rawConfig;

    started.pages = await mkdtemp(join(tmpdir(), 'sign-in-pages-'));
    await writeFile(join(started.pages, 'index.html'), '<title>the page</title>');

    await harness.update({
      root: api,
      workers: [
        {
          config: {
            ...raw,
            hyperdrive: hyperdriveTo(TEST_SIGN_IN_ROLE, SIGN_IN_PASSWORD),
            assets: { ...raw.assets, directory: started.pages },
            vars: {
              ...raw.vars,
              // Its requests go through Hyperdrive, whose login is the server's own role.
              DATA_URL: 'postgres://nobody@127.0.0.1:1/none',
              CORE_JWT_SECRET: config.auth.jwtSecret,
              CORE_SIGNING_KEY: config.auth.signingKey ?? '',
              LOG_LEVEL: 'silent',
            },
          },
        },
      ],
    });
    started.base = (await harness.listen()).url.origin;
  });

  afterAll(async () => {
    await harness.close();
    await rm(started.pages, { recursive: true, force: true });
  });

  const typePassword = (password: string, address = '') =>
    fetch(`${started.base}/core/v1/auth/sign-in`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'user-agent': 'Mozilla/5.0 (X11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0',
        'x-forwarded-for': address,
      },
      body: JSON.stringify({ email: PAT_ACME.email, password }),
    });

  it('signs in with a password erxes keeps, and keeps the session', async () => {
    await verifyEmail(t.server.browser().api, PAT_ACME.email, { newPassword: 'Pat-new-pass-1' });

    const answer = await typePassword('Pat-new-pass-1');
    const [cookie = ''] = answer.headers.getSetCookie();

    expect(await answer.json()).toEqual({ personal: true });
    expect(cookie).toMatch(
      /^__Host-erxes_id=.*HttpOnly.*Secure|^__Host-erxes_id=.*Secure.*HttpOnly/i,
    );

    const ask = (path: string) =>
      fetch(`${started.base}/core/v1/personal/${path}`, {
        headers: { cookie: cookie.split(';')[0] ?? '' },
      }).then((response) => response.json());

    expect(await ask('me')).toMatchObject({ email: PAT_ACME.email });
    expect(JSON.stringify(await ask('sessions'))).toContain('Chrome/143.0');
  });

  it('serves its page at every address of its own, in nobody’s frame', async () => {
    const page = await fetch(`${started.base}/sign-in?next=%2Fauthorize`);

    expect(await page.text()).toContain('the page');
    expect(page.headers.get('x-frame-options')).toBe('DENY');
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(page.headers.get('strict-transport-security')).toContain('max-age=');
    expect((await fetch(`${started.base}/static/js/gone.js`)).status).toBe(404);
  });

  it('sends plain http on to https', async () => {
    const answer = await harness.fetch('http://id.example/authorize?app=portal', {
      headers: { 'cf-visitor': '{"scheme":"http"}' },
      redirect: 'manual',
    });

    expect(answer.status).toBe(301);
    // The harness writes its own http back into the address; web's test sees the https.
    expect(answer.headers.get('location')).toMatch(/\/\/id\.example\/authorize\?app=portal$/);
  });

  it('goes on answering when callers leave before their answer', async () => {
    await Promise.all(Array.from({ length: 20 }, () => leave(started.base)));

    const statuses = await Promise.all(
      Array.from({ length: 20 }, async () => {
        const answer = await fetch(`${started.base}/core/v1/personal/me`);

        return answer.status;
      }),
    );

    expect(new Set(statuses)).toEqual(new Set([401]));
  });

  it('counts tries by the address Cloudflare names, whatever the caller says', async () => {
    const statuses = await Promise.all(
      Array.from({ length: 122 }, (_, index) =>
        typePassword('Wrong-pass-1', `203.0.113.${index}`).then(({ status }) => status),
      ),
    );

    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(2);
  });
});
