import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { readCookies } from '~/http/readCookies';
import { randomToken, safeEqual, sha256 } from '~/lib/crypto';
import { keep, take } from './onceRows';

/** How long a person may take to sign in before they are asked to start again. */
const ATTEMPT_SECONDS = 3600;

const isHttps = () => config.app.url.startsWith('https:');

/** One value for the browser, so sign-ins in several tabs all come back. */
const cookieName = () => (isHttps() ? '__Host-erxes_going' : 'erxes_going');

const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  // Comes along when the other site sends the browser back: a top-level GET.
  sameSite: 'lax',
  secure: isHttps(),
  path: '/',
  maxAge: ATTEMPT_SECONDS * 1000,
});

const TOKEN = /^[\w-]{43}$/;

const browserOf = (req: Request) => {
  const token = readCookies(req.headers.cookie)[cookieName()] ?? '';

  return TOKEN.test(token) ? token : null;
};

const Kept = z.object({ browser: z.string(), going: z.unknown() });

/**
 * Remembers what a browser leaves for, and answers the `state` it comes back with. Only the same
 * browser can come back: a link somebody else made leads nowhere.
 */
export const leave = (
  req: Request,
  res: Response,
  kind: string,
  going: unknown,
  state?: string,
) => {
  const browser = browserOf(req) ?? randomToken(32);

  res.cookie(cookieName(), browser, cookieOptions());

  return keep(kind, { browser: sha256(browser), going }, ATTEMPT_SECONDS, state);
};

/** What this browser left for with `state`, once; null for another browser's, or a late one. */
export const comeBack = async <T>(
  req: Request,
  kind: string,
  state: string,
  what: z.ZodType<T>,
) => {
  const browser = browserOf(req);
  const kept = browser ? await take(kind, state, Kept) : null;

  if (!browser || !kept || !safeEqual(kept.browser, sha256(browser))) return null;

  return what.parse(kept.going);
};
