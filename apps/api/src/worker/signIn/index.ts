import { DurableObject, env } from 'cloudflare:workers';
import { HSTS, toHttps } from '@erxes/core-contract/https';
import { type Host, runInHost } from '@erxes/core-db/host';
import { askServer } from '../askServer';
import { awakeTime, awakeUntil } from '../awake';
import { readName } from '../cores';
import { publicCore } from '../route';
import { TICK_MS, tickWatch } from '../tick';

/** What it is bound to, as wrangler.sign-in.jsonc names it, besides what core's Worker has. */
interface SignInEnv {
  SIGN_IN: { getByName: (name: string, options?: { locationHint?: string }) => SignIn };
  /** The build of the pages (apps/web/rsbuild.sign-in.config.ts). */
  ASSETS: { fetch: (url: URL) => Promise<Response> };
}

/** How long nobody calls a server before it may start anew. */
const QUIET_MS = 2000;

/** One running sign-in server, near Postgres, which one request asks several times. */
export class SignIn extends DurableObject {
  private readonly host: Host = { name: this.ctx.id.name ?? 'sign-in' };
  private started: Promise<number> | null = null;
  /** How many calls it answers now. */
  private calls = 0;
  private renewal: NodeJS.Timeout | undefined;
  private readonly awake = awakeTime();
  private readonly nextTick = tickWatch();

  private async start() {
    // Its modules take longer to load than a Worker may take to start.
    const { server } = await import('./server');

    server.start();

    return server.PORT;
  }

  private answer(request: Request) {
    return runInHost(this.host, async () => {
      this.started ??= this.start().catch((error: unknown) => {
        // The next call tries again.
        this.started = null;

        throw error;
      });

      return askServer(await this.started, request);
    });
  }

  /** Holds it awake until the next tick: Cloudflare stops an object without a timer. */
  async alarm() {
    this.nextTick.stop();

    if (!this.awake.isOn()) return;

    this.nextTick.waitFor(() => undefined);
    await this.ctx.storage.setAlarm(Date.now() + TICK_MS);
  }

  /**
   * For a while after a deploy, Cloudflare may start a server on the code of the one before. It
   * serves with that, and stops once nobody calls it for a moment: the next call starts it anew.
   */
  override async fetch(request: Request) {
    clearTimeout(this.renewal);
    this.calls += 1;

    const isHeld = this.awake.isOn();

    this.awake.extend(awakeUntil(request));

    try {
      if (!isHeld) await this.alarm();

      return await this.answer(request);
    } finally {
      this.calls -= 1;

      if (this.calls === 0 && readName(this.ctx.id.name).deploy !== env.VERSION.timestamp)
        this.renewal = setTimeout(
          () => this.ctx.abort('started on the code of another deploy'),
          QUIET_MS,
        );
    }
  }
}

/** What the server answers itself; every other path is a page. */
const isServed = (path: string) =>
  /^\/(?:core|apps|picture)\//.test(path) ||
  ['/authorize', '/bridge', '/enter', '/home'].includes(path);

/**
 * Visitors share a few of them, as signed-out ones do core's: each has its own connections. Every
 * deploy starts its own, because one that runs already can keep the code it started with.
 */
const serverFor = (bound: SignInEnv, address: string) =>
  bound.SIGN_IN.getByName(
    `${env.VERSION.timestamp}/${publicCore(address)}`,
    env.CORE_LOCATION ? { locationHint: env.CORE_LOCATION } : {},
  );

/** The request as the server gets it: from the visitor's address, at the host the browser used. */
const toServer = (request: Request, url: URL) => {
  const headers = new Headers(request.headers);
  const address = request.headers.get('cf-connecting-ip') ?? '';

  // Cloudflare's word for who is calling; what the caller says in X-Forwarded-For is dropped.
  headers.set('x-forwarded-for', address);
  headers.set('x-forwarded-host', url.host);
  headers.set('x-forwarded-proto', url.protocol.slice(0, -1));

  // A redirect is the browser's to follow.
  return { address, request: new Request(request, { headers, redirect: 'manual' }) };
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
  fetch: async (incoming: Request, bound: SignInEnv) => {
    const encrypted = toHttps(incoming);

    if (encrypted) return encrypted;

    const url = new URL(incoming.url);

    if (isServed(url.pathname)) {
      const { address, request } = toServer(incoming, url);
      const served = await serverFor(bound, address).fetch(request);
      const answer = new Response(served.body, served);

      answer.headers.set('Strict-Transport-Security', HSTS);

      return answer;
    }

    // A script of an older build is gone, and index.html in its place would be cached as that script.
    if (url.pathname.startsWith('/static/')) return new Response(null, { status: 404 });

    return page(bound, url);
  },
};
