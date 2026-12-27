import { HSTS, toHttps } from '@erxes/core-contract/https';
import { patternsIn, subdomainAt } from '@erxes/core-contract/oldAddresses';

type Env = {
  /** Core's Worker: it has no public address. */
  CORE: { fetch: (request: Request) => Promise<Response> };
  /** The build's files. */
  ASSETS: { fetch: (url: URL) => Promise<Response> };
  /** The files of the builds before (`keepBuild.ts`), by path. */
  BUILDS: { get: (key: string) => Promise<{ body: ReadableStream<Uint8Array> } | null> };
  /** Where hosted plugins' screens are served from, with spaces between; unset: any site may be framed. */
  PLUGIN_FRAMES?: string;
  /** The addresses workspaces had before, as core knows them (docs/moving-address.md). */
  APP_URLS_RETIRED?: string;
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
  const answer = new Response(file.body, file);

  answer.headers.set('Strict-Transport-Security', HSTS);

  if (env.PLUGIN_FRAMES)
    answer.headers.set(
      'Content-Security-Policy',
      ["frame-src 'self'", ...VIDEO_FRAMES, env.PLUGIN_FRAMES].join(' '),
    );

  return answer;
};

const TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * A script, style or picture this build doesn't have: a tab opened before the last deploys asks for
 * one of its own build, which `keepBuild.ts` kept. Never index.html, which the browser would cache
 * as that script.
 */
const olderFile = async (env: Env, path: string) => {
  const file = await env.BUILDS.get(path.slice(1));

  if (!file) return new Response(null, { status: 404 });

  return new Response(file.body, {
    headers: {
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Type': TYPES[path.slice(path.lastIndexOf('.') + 1)] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};

/**
 * erxes web on Cloudflare Workers. Cloudflare serves the build's files itself; this gets every
 * other path: core's, and the app's pages, `/` included, which are index.html.
 */
export default {
  fetch: async (request: Request, env: Env) => {
    const encrypted = toHttps(request);

    if (encrypted) return encrypted;

    const url = new URL(request.url);

    if (isCore(url.pathname)) return env.CORE.fetch(toCore(request, url));

    if (url.pathname.startsWith('/static/')) return olderFile(env, url.pathname);

    // The address a workspace had before: core leads its pages on to today's.
    if (subdomainAt(url.host, patternsIn(env.APP_URLS_RETIRED)))
      return env.CORE.fetch(toCore(request, url));

    return page(env, url);
  },
};
