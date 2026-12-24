type Env = {
  /** Core's API, through the tunnel beside it: it has no public address. */
  CORE: { fetch: (request: Request) => Promise<Response> };
  /** The build's files. */
  ASSETS: { fetch: (url: URL) => Promise<Response> };
};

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

  // The binding knows core's address and port, and takes http from the URL. A redirect is the
  // browser's to follow.
  return new Request(new URL(`${url.pathname}${url.search}`, 'http://core'), {
    ...(request.body && { body: request.body, duplex: 'half' }),
    method: request.method,
    headers,
    redirect: 'manual',
    signal: request.signal,
  });
};

/**
 * erxes web on Cloudflare Workers. Cloudflare serves the build's files itself; this gets every
 * other path: core's, and the app's pages, which are index.html.
 */
export default {
  fetch: async (request: Request, env: Env) => {
    const url = new URL(request.url);

    if (isCore(url.pathname)) return env.CORE.fetch(toCore(request, url));

    // A script of an older build is gone, and index.html in its place would be cached as that script.
    if (url.pathname.startsWith('/static/')) return new Response(null, { status: 404 });

    return env.ASSETS.fetch(new URL('/', url));
  },
};
