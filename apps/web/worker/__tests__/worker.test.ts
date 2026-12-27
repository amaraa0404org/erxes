import { createServer } from 'node:http';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';
import worker from '../index';

/** Core's stand-in: answers with what it was sent. */
const core = createServer((req, res) => {
  const chunks: Buffer[] = [];

  req.on('data', (chunk: Buffer) => chunks.push(chunk));
  req.on('end', () => {
    if (req.url === '/core/v1/redirect')
      res.writeHead(302, { location: 'https://elsewhere.example/' });

    res.end(
      JSON.stringify({
        method: req.method,
        url: req.url,
        body: Buffer.concat(chunks).toString(),
        cookie: req.headers.cookie,
        ip: req.headers['x-forwarded-for'],
        host: req.headers['x-forwarded-host'],
        proto: req.headers['x-forwarded-proto'],
      }),
    );
  });
});

let coreUrl = '';

const env = {
  /** Like Cloudflare's binding: the stand-in's address, whatever host the URL has. */
  CORE: {
    fetch: (request: Request) => {
      const { pathname, search } = new URL(request.url);

      return fetch(new Request(new URL(`${pathname}${search}`, coreUrl), request));
    },
  },
  ASSETS: { fetch: async (url: URL) => new Response(`file ${url.pathname}`) },
  BUILDS: {
    get: async (key: string) =>
      key === 'static/js/older.1a2b3c4d5e.js' ? { body: new Blob(['older()']).stream() } : null,
  },
};

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    core.listen(0, '127.0.0.1', resolve);
  });

  const address = core.address();

  if (!address || typeof address === 'string') throw new Error('the stand-in has no port');

  coreUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  core.close();
});

const visit = (path: string, init?: RequestInit) =>
  worker.fetch(new Request(`https://acme.example${path}`, init), env);

test('core gets the path, query, body and cookie as sent', async () => {
  const response = await visit('/core/v1/customers?limit=2&q=a%20b', {
    method: 'POST',
    body: '{"a":1}',
    headers: { cookie: 'session=s' },
  });

  expect(await response.json()).toMatchObject({
    method: 'POST',
    url: '/core/v1/customers?limit=2&q=a%20b',
    body: '{"a":1}',
    cookie: 'session=s',
    host: 'acme.example',
    proto: 'https',
  });
});

test('core gets the visitor’s address from Cloudflare, not one the caller made up', async () => {
  const response = await visit('/core/v1/setup', {
    headers: { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' },
  });

  expect(await response.json()).toMatchObject({ ip: '203.0.113.7' });
});

test.each([
  '/gateway/pl:core/core-login?token=t',
  '/.well-known/oauth-protected-resource/core/v1/mcp',
])('%s goes to core', async (path) => {
  expect(await (await visit(path)).json()).toMatchObject({ url: path });
});

test('a redirect goes back to the browser', async () => {
  const response = await visit('/core/v1/redirect');

  expect(response.status).toBe(302);
  expect(response.headers.get('location')).toBe('https://elsewhere.example/');
});

test('a page of the app is index.html', async () => {
  expect(await (await visit('/settings/team?tab=roles')).text()).toBe('file /');
});

test('a tab from before the last deploy still gets the scripts of its build', async () => {
  const answer = await visit('/static/js/older.1a2b3c4d5e.js');

  expect(await answer.text()).toBe('older()');
  expect(answer.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  expect(answer.headers.get('cache-control')).toContain('immutable');
});

/** Opens an address of a server that had two others before. */
const visitMoved = (address: string) =>
  worker.fetch(new Request(address), {
    ...env,
    APP_URLS_RETIRED: 'https://{subdomain}.old.example, https://{subdomain}.older.example',
  });

test('an address a workspace had before shows core’s page, and still has the scripts of old tabs', async () => {
  const [page, script, home] = await Promise.all([
    visitMoved('https://acme.old.example/contacts?status=new'),
    visitMoved('https://acme.older.example/static/js/older.1a2b3c4d5e.js'),
    visitMoved('https://acme.example/contacts'),
  ]);

  expect(await page.json()).toMatchObject({
    url: '/contacts?status=new',
    host: 'acme.old.example',
  });
  expect(await script.text()).toBe('older()');
  expect(await home.text()).toBe('file /');
});

test.each(['/', '/o/acme/notes?tab=mine', '/core/v1/auth/me', '/static/js/older.1a2b3c4d5e.js'])(
  'plain http goes on to https: %s',
  async (path) => {
    const answer = await worker.fetch(
      new Request(`http://acme.example${path}`, { headers: { 'cf-visitor': '{"scheme":"http"}' } }),
      env,
    );

    expect(answer.status).toBe(301);
    expect(answer.headers.get('location')).toBe(`https://acme.example${path}`);
  },
);

test('a page tells the browser to stay on https', async () => {
  const answer = await visit('/', { headers: { 'cf-visitor': '{"scheme":"https"}' } });

  expect(answer.status).toBe(200);
  expect(answer.headers.get('strict-transport-security')).toBe('max-age=31536000');
});

test('a script no build has is not found', async () => {
  expect((await visit('/static/js/gone.js')).status).toBe(404);
});

test('with hosted plugins, every page frames only their site, itself and video players', async () => {
  const frames = 'https://plugins.example/ui/';

  const answers = await Promise.all(
    ['/', '/sign-in', '/o/acme/notes'].map((path) =>
      worker.fetch(new Request(`https://acme.example${path}`), { ...env, PLUGIN_FRAMES: frames }),
    ),
  );

  for (const answer of answers) {
    expect(answer.headers.get('content-security-policy')).toBe(
      `frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://*.cloudflarestream.com ${frames}`,
    );
  }
});

test('without hosted plugins, a page gets no policy', async () => {
  expect((await visit('/')).headers.has('content-security-policy')).toBe(false);
});
