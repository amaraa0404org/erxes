import { getPool, rateLimits } from '@erxes/core-db';
import { getTableName } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import ipaddr from 'ipaddr.js';
import { RateLimiterPostgres, RateLimiterRes } from 'rate-limiter-flexible';
import { fail } from '~/http/errors';
import { afterAnswer } from '~/lib/afterAnswer';
import { sha256 } from '~/lib/crypto';
import { logger } from '~/logger';
import { portalClaimsOfCall } from '~/modules/customerAuth/portalCalls';

interface Window {
  windowSeconds: number;
  max: number;
}

const limiterOf = (options: Window) =>
  new RateLimiterPostgres({
    // The limiter names its statements; a transaction pooler (Supabase 6543)
    // can't keep named statements, so they go to the pool unnamed.
    storeClient: {
      query: (query: { text: string; values?: unknown[] }) =>
        getPool().query(query.text, query.values),
    },
    storeType: 'pool',
    tableName: getTableName(rateLimits),
    // The table comes from core's migrations, never from the limiter.
    tableCreated: true,
    // Its timer would keep a core on Workers awake: `maintenance.cleanup` removes them.
    clearExpiredByTimeout: false,
    points: options.max,
    duration: options.windowSeconds,
  });

const countOn = (limiter: ReturnType<typeof limiterOf>) => async (key: string) => {
  try {
    await limiter.consume(key);

    return null;
  } catch (rejection) {
    if (!(rejection instanceof RateLimiterRes)) throw rejection;

    return Math.ceil(rejection.msBeforeNext / 1000);
  }
};

/**
 * A fixed-window count per key in `core_rate_limits`, so every replica shares one count. Counts
 * one for `key` and resolves to null, or to the seconds until the window ends when `max` is used up.
 */
export const fixedWindow = (options: Window) => countOn(limiterOf(options));

/**
 * Counts what one person does (by their account, whichever workspace they do it in) and answers
 * 429 TOO_MANY_REQUESTS once one of the windows is used up.
 */
export const personLimit = (what: string, windows: Window[]) => {
  const counters = windows.map((window) => fixedWindow(window));

  return async (accountId: string) => {
    const waits = await Promise.all(
      counters.map((count, index) =>
        count(`${what}:${windows[index]?.windowSeconds}:${accountId}`),
      ),
    );

    const wait = Math.max(...waits.map((seconds) => seconds ?? 0));

    if (wait > 0) {
      throw fail('TOO_MANY_REQUESTS', `Too many requests: try again in ${wait} seconds`);
    }
  };
};

/**
 * A fixed-window limit per key, a first line against floods from one address.
 * (Per-account sign-in lockout is in the database too.) A guess that was right doesn't count.
 */
const rateLimit = (
  options: Window & {
    key: (req: Request) => string | null | Promise<string | null>;
    isGuess?: (req: Request) => boolean;
  },
) => {
  const limiter = limiterOf(options);
  const count = countOn(limiter);

  return async (req: Request, res: Response, next: NextFunction) => {
    const key = await options.key(req);

    if (!key) return next();

    const retryAfter = await count(key);

    if (retryAfter !== null) {
      res.set('Retry-After', String(retryAfter));
      throw fail('TOO_MANY_REQUESTS', `Too many attempts: try again in ${retryAfter} seconds`);
    }

    // Counted until then, so guesses sent at once are all counted.
    if (options.isGuess?.(req)) {
      res.once('finish', () => {
        if (res.statusCode >= 400) return;

        afterAnswer(
          limiter.reward(key).catch((error: unknown) => {
            logger.error({ err: error }, 'a right sign-in stays counted as a guess');
          }),
        );
      });
    }

    return next();
  };
};

/**
 * Who an address counts as: itself, or its /64 for IPv6, which is the least one connection has (it
 * could call from a new address each time).
 */
const networkOf = (address: string) => {
  if (!ipaddr.isValid(address)) return address;

  const parsed = ipaddr.process(address);

  return 'parts' in parsed
    ? `${parsed.parts
        .slice(0, 4)
        .map((part) => part.toString(16))
        .join(':')}::/64`
    : parsed.toString();
};

const ip = (req: Request) => networkOf(req.ip ?? req.socket.remoteAddress ?? 'unknown');

/**
 * A portal's visitor, counted on that portal alone. A browser calls from the visitor's address; a
 * portal's server (a secret key's token) names it in `X-Visitor-Ip`, or counts as one visitor.
 */
const portalVisitor = async (req: Request) => {
  const claims = await portalClaimsOfCall(req.get('x-portal-token'), req.get('origin')).catch(
    () => null,
  );

  if (!claims) return ip(req);

  if (claims.knd === 'publishable') return `${claims.sub}:${ip(req)}`;

  const visitor = req.get('x-visitor-ip')?.trim() ?? '';

  return ipaddr.isValid(visitor) ? `${claims.sub}:${networkOf(visitor)}` : claims.sub;
};

/** What apps acting as members (MCP clients) may do. */
const appLimits = () => ({
  /** MCP calls: 600 a minute per token or key, whoever holds it. */
  mcp: rateLimit({
    windowSeconds: 60,
    max: 600,
    key: (req) => `mcp:${sha256(req.headers.authorization ?? ip(req)).slice(0, 32)}`,
  }),
  /** Apps registering themselves for OAuth: 20 an hour per address. */
  oauthRegister: rateLimit({
    windowSeconds: 3600,
    max: 20,
    key: (req) => (req.method === 'POST' ? `oauth-register:${ip(req)}` : null),
  }),
  /** Apps trading and renewing OAuth tokens: 600 a minute per address (an AI service has few). */
  oauth: rateLimit({
    windowSeconds: 60,
    max: 600,
    key: (req) => (req.method === 'POST' ? `oauth:${ip(req)}` : null),
  }),
});

/** Where a code or a link is emailed to whom the caller names: no guess, so every call counts. */
const EMAILING = new Set(['/core/v1/personal/start', '/core/v1/auth/password-reset']);

/** What people do to sign in. */
const signInLimits = () => ({
  /**
   * Sign-in and first-run setup, per address: 120 a minute, and 300 in 15 minutes that were wrong
   * or email somebody. So an office signs in together, and nobody guesses more than 20 a minute.
   */
  signIn: [
    rateLimit({
      windowSeconds: 60,
      max: 120,
      key: (req) => (req.method === 'POST' ? `sign-in:${ip(req)}` : null),
    }),
    rateLimit({
      windowSeconds: 15 * 60,
      max: 300,
      key: (req) => (req.method === 'POST' ? `sign-in-guess:${ip(req)}` : null),
      isGuess: (req) => !EMAILING.has(req.baseUrl),
    }),
  ],
  /**
   * Sign-in through another service or the sign-in server, both ways: 600 a minute per address (an
   * office, up to five calls each). Nothing can be guessed there.
   */
  signInMethod: rateLimit({
    windowSeconds: 60,
    max: 600,
    key: (req) => `sign-in-method:${ip(req)}`,
  }),
  /** Pages opened at a workspace's old address, two calls each: 600 a minute per address (an office). */
  arrive: rateLimit({
    windowSeconds: 60,
    max: 600,
    key: (req) => `arrive:${ip(req)}`,
  }),
  /** Links that open another of a member's organisations: 60 a minute per address (an office). */
  organizationSwitch: rateLimit({
    windowSeconds: 60,
    max: 60,
    key: (req) => `organization-switch:${ip(req)}`,
  }),
});

/** What a portal's visitors do. */
const portalLimits = () => ({
  /**
   * Customer sign-in codes, asked for and typed: 10 a minute per visitor of a portal (the
   * codes themselves are limited per email and phone in the database).
   */
  customerCode: rateLimit({
    windowSeconds: 60,
    max: 10,
    key: async (req) =>
      req.method === 'POST' ? `customer-code:${await portalVisitor(req)}` : null,
  }),
  /**
   * Portal contact form messages: 10 a minute per visitor (each email address on a portal is
   * limited to 5 an hour too, `portalContact`).
   */
  portalContact: rateLimit({
    windowSeconds: 60,
    max: 10,
    key: async (req) =>
      req.method === 'POST' ? `portal-contact:${await portalVisitor(req)}` : null,
  }),
  /** Pictures customers upload: 10 a minute per visitor. */
  customerPicture: rateLimit({
    windowSeconds: 60,
    max: 10,
    key: async (req) =>
      req.method === 'POST' ? `customer-picture:${await portalVisitor(req)}` : null,
  }),
});

/** The app's limits, on the database `configureDb()` set up. */
export const createRateLimits = () => ({
  ...signInLimits(),
  ...portalLimits(),
  ...appLimits(),
  /**
   * Plugins and portals trading a secret for a token: 120 a minute for each secret from an address,
   * and 3000 in all (many call from one host's addresses, and one's old secret must not stop the
   * others). After the JSON parser: the secret is in the body.
   */
  token: [
    rateLimit({
      windowSeconds: 60,
      max: 3000,
      key: (req) => (req.method === 'POST' ? `token:${ip(req)}` : null),
    }),
    rateLimit({
      windowSeconds: 60,
      max: 120,
      key: (req) =>
        req.method === 'POST'
          ? `token:${ip(req)}:${sha256(JSON.stringify(req.body) ?? '').slice(0, 32)}`
          : null,
    }),
  ],
  /**
   * Calls to plugins' public routes: 600 a minute per address for each plugin and organisation,
   * by the route's decoded names, and 3000 a minute per address in all (a webhook sender calls
   * for many organisations from the same addresses).
   */
  pluginPublic: [
    rateLimit({
      windowSeconds: 60,
      max: 3000,
      key: (req) => `plugin-public:${ip(req)}`,
    }),
    rateLimit({
      windowSeconds: 60,
      max: 600,
      key: (req) =>
        `plugin-public:${ip(req)}:${String(req.params.name)}:${String(req.params.orgId)}`,
    }),
  ],
  /**
   * Email providers' event webhooks: 3000 a minute per address (SendGrid batches its events, SNS
   * posts one a message, both from shared addresses and both retry what was refused).
   */
  emailEvents: [
    rateLimit({
      windowSeconds: 60,
      max: 3000,
      key: (req) => `email-events:${ip(req)}`,
    }),
  ],
  automationHooks: [
    rateLimit({
      windowSeconds: 60,
      max: 3000,
      key: (req) => `automation-hooks:${ip(req)}`,
    }),
    rateLimit({
      windowSeconds: 60,
      max: 600,
      key: (req) => `automation-hooks:${ip(req)}:${String(req.params.id)}`,
    }),
  ],
  appHooks: [
    rateLimit({
      windowSeconds: 60,
      max: 6000,
      key: (req) => `app-hooks:${ip(req)}`,
    }),
    rateLimit({
      windowSeconds: 60,
      max: 1200,
      key: (req) => `app-hooks:${ip(req)}:${String(req.params.id)}`,
    }),
  ],
  /** Published reports, opened by anyone with the link: 300 a minute per address. */
  publicArtifact: rateLimit({
    windowSeconds: 60,
    max: 300,
    key: (req) => (req.method === 'GET' || req.method === 'HEAD' ? `artifact:${ip(req)}` : null),
  }),
  /** Uploads through signed links: 120 a minute per address. */
  upload: rateLimit({
    windowSeconds: 60,
    max: 120,
    key: (req) => (req.method === 'PUT' ? `upload:${ip(req)}` : null),
  }),
});
