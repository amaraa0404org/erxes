import { HSTS, toHttps } from '@erxes/core-contract/https';
import { httpWorker } from '../httpWorker';

/** What it is bound to, as wrangler.sign-in.jsonc names it, besides what core's Worker has. */
interface SignInEnv {
  /** The build of the pages (apps/web/rsbuild.sign-in.config.ts). */
  ASSETS: { fetch: (url: URL) => Promise<Response> };
}

const http = httpWorker(async () => (await import('./server')).app);

/** What the server answers itself; every other path is a page. */
const isServed = (path: string) =>
  /^\/(?:core|apps|picture)\//.test(path) ||
  ['/authorize', '/bridge', '/enter', '/home'].includes(path);

/** The request as the server gets it: from the visitor's address, at the host the browser used. */
const toServer = (request: Request, url: URL) => {
  const headers = new Headers(request.headers);

  // Cloudflare's word for who is calling; what the caller says in X-Forwarded-For is dropped.
  headers.set('x-forwarded-for', request.headers.get('cf-connecting-ip') ?? '');
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', url.protocol.slice(0, -1));

  // A redirect is the browser's to follow.
  return new Request(request, { headers, redirect: 'manual' });
};

/** index.html, which runs its own scripts only and is shown in nobody's frame. */
const page = async (bound: SignInEnv, url: URL) => {
  const file = await bound.ASSETS.fetch(new URL('/', url));
  const answer = new Response(file.body, file);

  Object.entries({
    'Content-Security-Policy': [
      "default-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: https:",
      "font-src 'self' data: https://fonts.gstatic.com",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': HSTS,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  }).forEach(([name, value]) => answer.headers.set(name, value));

  return answer;
};

/**
 * The sign-in server on Cloudflare Workers, at an address of its own (docs/personal-accounts.md):
 * core's sign-in with a database role for people's accounts, and the pages it is used from.
 */
export default {
  fetch: async (incoming: Request, bound: SignInEnv, context: unknown) => {
    const encrypted = toHttps(incoming);

    if (encrypted) return encrypted;

    const url = new URL(incoming.url);

    if (isServed(url.pathname)) {
      const served = await http.fetch(toServer(incoming, url), bound, context);
      const answer = new Response(served.body, served);

      answer.headers.set('Strict-Transport-Security', HSTS);

      return answer;
    }

    // A script of an older build is gone, and index.html in its place would be cached as that script.
    if (url.pathname.startsWith('/static/')) return new Response(null, { status: 404 });

    return page(bound, url);
  },
};
