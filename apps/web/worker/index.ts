type Env = {
  /** Core's Worker: it has no public address. */
  CORE: { fetch: (request: Request) => Promise<Response> };
  /** The build's files. */
  ASSETS: { fetch: (url: URL) => Promise<Response> };
  /** Where hosted plugins' screens are served from, with spaces between; unset: any site may be framed. */
  PLUGIN_FRAMES?: string;
};

/** Players that notes, posts and events show videos with (erxes-ui's `videoEmbed.ts`). */
const VIDEO_FRAMES = [
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://*.cloudflarestream.com',
];

/** What the browser's address serves from core, so the session cookie stays first-party. */
const isCore = (path: string) =>
  path.startsWith('/core/') ||
  // erxes.io's "open workspace" link (the path old erxes used).
  path === '/gateway/pl:core/core-login' ||
  // OAuth discovery for MCP clients (RFC 8414, RFC 9728).
  path.startsWith('/.well-known/oauth-');

/** The request as core gets it: from the visitor's address, at the host the browser used. */
const toCore = (request: Request, url: URL) => {
  const headers = new Headers(request.headers);

  // Cloudflare's word for who is calling; what the caller says in X-Forwarded-For is dropped.
  headers.set('x-forwarded-for', request.headers.get('cf-connecting-ip') ?? '');
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', url.protocol.slice(0, -1));

  // Whatever the host, the binding calls core. A redirect is the browser's to follow.
  return new Request(new URL(`${url.pathname}${url.search}`, 'http://core'), {
    ...(request.body && { body: request.body, duplex: 'half' }),
    method: request.method,
    headers,
    redirect: 'manual',
    signal: request.signal,
  });
};

/**
 * index.html. A hosted plugin's screen is a stranger's page in a frame: a frame that could go to
 * any site would take what it knows along in the address, so pages may frame only known ones.
 */
const page = async (env: Env, url: URL) => {
  const file = await env.ASSETS.fetch(new URL('/', url));

  if (!env.PLUGIN_FRAMES) return file;

  const answer = new Response(file.body, file);

  answer.headers.set(
    'Content-Security-Policy',
    ["frame-src 'self'", ...VIDEO_FRAMES, env.PLUGIN_FRAMES].join(' '),
  );

  return answer;
};

/**
 * erxes web on Cloudflare Workers. Cloudflare serves the build's files itself; this gets every
 * other path: core's, and the app's pages, `/` included, which are index.html.
 */
export default {
  fetch: async (request: Request, env: Env) => {
    const url = new URL(request.url);

    if (isCore(url.pathname)) return env.CORE.fetch(toCore(request, url));

    // A script of an older build is gone, and index.html in its place would be cached as that script.
    if (url.pathname.startsWith('/static/')) return new Response(null, { status: 404 });

    return page(env, url);
  },
};
