import type { RedirectSignIn } from '@erxes/extension';
import { ORPCError } from '@orpc/server';
import { type CookieOptions, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { signInMethod } from '~/extensions/extensions';
import { personOfCookie } from '~/http/accountSession';
import { readCookies } from '~/http/cookies';
import { fail } from '~/http/errors';
import { randomToken, safeEqual } from '~/lib/crypto';
import { signJwt, verifyJwt } from '~/lib/signing';
import { connectMethod, enterWithIdentity } from '../personal/methods';
import { signInMemberWithIdentity } from './memberIdentity';
import { finishSignIn } from './memberSession';

const COOKIE = 'erxes_sign_in';
const PATH = '/core/v1/sign-in';
const MINUTES = 10;
const STATE = { typ: 'erxes-sign-in+jwt', audience: 'erxes-core' };

/** One sign-in on its way through another service, kept by the browser that started it. */
const Attempt = z.object({
  method: z.string(),
  state: z.string(),
  secret: z.string().nullable(),
  /** Where they were going. */
  next: z.string(),
  /** Connecting the method to this account, not signing in. */
  connect: z.string().nullable(),
});

type Attempt = z.infer<typeof Attempt>;

const StartQuery = z.object({
  next: z.string().max(2000).optional(),
  email: z.string().max(254).optional(),
  connect: z.literal('1').optional(),
});

/** Methods need one address to come back to, so none work while each organisation has its own. */
export const signInMethodsWork = () => !config.app.url.includes('{subdomain}');

const redirectUriOf = (method: string) => `${config.app.url}${PATH}/${method}/callback`;

/** A page of this erxes; anything else is home. */
const ownPage = (next: string | undefined) => {
  const url = next?.startsWith('/') ? URL.parse(next, config.app.url) : null;

  return url?.origin === new URL(config.app.url).origin ? `${url.pathname}${url.search}` : '/';
};

const cookieOptions = (req: Request): CookieOptions => ({
  httpOnly: true,
  // Comes back with the service's redirect, a top-level GET.
  sameSite: 'lax',
  secure: req.secure,
  path: PATH,
});

const redirectMethod = (id: string): RedirectSignIn => {
  const method = signInMethodsWork() ? signInMethod(id) : undefined;

  if (method?.kind !== 'redirect') {
    throw fail('SIGN_IN_UNAVAILABLE', "This server doesn't sign in that way");
  }

  return method;
};

/** What the sign-in page says when it didn't work: core's own sentence, or a general one. */
const problemOf = (error: unknown, label: string) =>
  error instanceof ORPCError
    ? error.message
    : `Signing in with ${label} didn't work. Try again, or use another way.`;

/** `page` with `added` in its query. */
const pageWith = (page: string, added: Record<string, string>) => {
  const url = new URL(page, config.app.url);

  Object.entries(added).forEach(([name, value]) => url.searchParams.set(name, value));

  return `${url.pathname}${url.search}`;
};

/** Tokens go after `#`: a fragment stays out of logs and the next page's referrer. */
const signInPage = (next: string, fragment: Record<string, string>) =>
  `${next === '/' ? '/' : pageWith('/', { next })}#${new URLSearchParams(fragment).toString()}`;

const start = async (req: Request, res: Response) => {
  const id = String(req.params.method);
  const method = redirectMethod(id);
  const query = StartQuery.safeParse(req.query).data ?? {};
  const person = query.connect ? await personOfCookie(req) : null;

  // Another site can't start connecting its own account to yours.
  if (query.connect && (!person || req.get('sec-fetch-site') === 'cross-site')) {
    throw fail('UNAUTHORIZED', 'Sign in to continue');
  }

  const state = randomToken(24);

  const { url, secret } = await method.start({
    redirectUri: redirectUriOf(id),
    state,
    email: query.email ?? person?.email ?? null,
  });

  const attempt = await signJwt(
    {
      method: id,
      state,
      secret: secret ?? null,
      next: ownPage(query.next),
      connect: person?.accountId ?? null,
    } satisfies Attempt,
    { ...STATE, expiresInSeconds: MINUTES * 60 },
  );

  res.cookie(COOKIE, attempt, { ...cookieOptions(req), maxAge: MINUTES * 60_000 });
  res.redirect(302, url);
};

/** Who the service says came back, for the attempt this browser started. */
const whoCameBack = async (req: Request, method: RedirectSignIn, attempt: Attempt) => {
  const url = new URL(req.originalUrl, config.app.url);

  if (!safeEqual(attempt.state, url.searchParams.get('state') ?? '')) {
    throw fail('CHALLENGE_EXPIRED', 'That sign-in was started somewhere else. Try again.');
  }

  return method.finish({
    url,
    redirectUri: redirectUriOf(method.id),
    state: attempt.state,
    secret: attempt.secret,
  });
};

/** Connects the method, for a person who started from their own Security page. */
const connect = async (req: Request, method: RedirectSignIn, attempt: Attempt) => {
  const person = await personOfCookie(req);

  if (!person || person.accountId !== attempt.connect) {
    throw fail('UNAUTHORIZED', 'You were signed out meanwhile. Sign in and connect it again.');
  }

  await connectMethod(person, method, await whoCameBack(req, method, attempt));

  return pageWith(attempt.next, { connected: method.id });
};

/** Signs in, and answers the page to go on to. */
const signIn = async (req: Request, res: Response, method: RedirectSignIn, attempt: Attempt) => {
  const identity = await whoCameBack(req, method, attempt);
  const context = { req, res };

  const answer = config.auth.multiOrg
    ? await enterWithIdentity(context, method, identity)
    : await finishSignIn(
        context,
        await signInMemberWithIdentity(method, identity, req.get('host')),
      );

  if ('challenge' in answer) return signInPage(attempt.next, { challenge: answer.challenge });

  return 'ticket' in answer ? signInPage(attempt.next, { ticket: answer.ticket }) : attempt.next;
};

const finish = async (req: Request, res: Response) => {
  const method = redirectMethod(String(req.params.method));
  const token = readCookies(req.headers.cookie)[COOKIE] ?? '';
  const attempt = await verifyJwt(token, Attempt, STATE).catch(() => null);

  res.clearCookie(COOKIE, cookieOptions(req));

  if (attempt?.method !== method.id) {
    return res.redirect(302, pageWith('/', { problem: 'That sign-in took too long. Try again.' }));
  }

  try {
    const page = attempt.connect
      ? await connect(req, method, attempt)
      : await signIn(req, res, method, attempt);

    return res.redirect(302, page);
  } catch (error) {
    req.log.warn({ err: error, method: method.id }, 'sign-in method failed');

    const back = attempt.connect
      ? attempt.next
      : pageWith('/', attempt.next === '/' ? {} : { next: attempt.next });

    return res.redirect(302, pageWith(back, { problem: problemOf(error, method.label) }));
  }
};

/**
 * Signing in through another service's page: `GET /core/v1/sign-in/<method>` goes there and its
 * `callback` comes back. `connect=1` adds the method to the account signed in here instead.
 */
export const signInMethodsRouter = Router();

signInMethodsRouter.get('/:method', start);

signInMethodsRouter.get('/:method/callback', finish);
