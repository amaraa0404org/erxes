import { accounts, accountSessions, withAccount } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { forwardCookies } from '~/http/accountSession';
import { config } from '~/config';
import { forgetMemberSessions } from '~/http/memberSessions';
import { signJwt, verifyJwt } from '~/lib/signing';
import { httpOf, type CoreContext } from '~/orpc';
import { recordPersonalEvent } from './activity';
import { auth } from './betterAuth';
import { answered } from './betterAuthErrors';
import { claimMembers } from './claimMembers';
import { membershipsOf } from './membership';

export interface Arrival {
  /** The sign-in method they came through; null for a password or an emailed code. */
  method: string | null;
  /** What the account's activity shows. */
  how: string;
}

const CHALLENGE = { typ: 'erxes-account-factor+jwt', audience: 'erxes-account' };

const Challenge = z.object({
  sub: z.string(),
  /** Better Auth's cookie for a sign-in waiting for its second step, as it signed it. */
  cookie: z.string(),
  method: z.string().nullable(),
});

const SignedIn = z.object({ token: z.string(), user: z.object({ id: z.string() }) });

type Answer = Promise<{ headers: Headers; response: unknown }>;

/** Better Auth's own name for the cookie of a pending second step. */
const factorCookieName = async () => (await auth().$context).createAuthCookie('two_factor').name;

/**
 * A cookie Better Auth sets: as it goes to the browser, and the value it signed. Set twice in one
 * answer (a session renewed, then replaced), the last one is what the browser keeps.
 */
export const signedCookie = (headers: Headers, name: string) => {
  const set = headers.getSetCookie().findLast((cookie) => cookie.startsWith(`${name}=`));
  const cookie = set?.slice(name.length + 1).split(';')[0];

  if (!cookie) throw new Error(`better auth set no ${name} cookie`);

  return { cookie, value: decodeURIComponent(cookie).split('.')[0] ?? '' };
};

/** The token of the session Better Auth's answer starts. */
export const tokenIn = (headers: Headers) => signedCookie(headers, config.auth.accountCookie).value;

/** This browser is `accountId`'s now, with every workspace their email belongs to. */
export const arrive = async (
  context: CoreContext,
  { headers, accountId, email }: { headers: Headers; accountId: string; email: string },
) => {
  const { req, res } = httpOf(context);

  // A sign-in server knows no workspaces: erxes does this when they get there.
  if (!config.signInServer.home) {
    await claimMembers(accountId, email);

    const workspaces = await membershipsOf(accountId);

    // Whoever used this browser before may have left their own session in one of them.
    await forgetMemberSessions(
      req,
      res,
      workspaces.map(({ orgId }) => orgId),
    );
  }

  // Last: a member's session from before had a cookie of this name, and the browser keeps the last.
  forwardCookies(res, headers);
};

/** Signs a proved person in on this browser. */
export const open = async (
  context: CoreContext,
  { headers, token, accountId }: { headers: Headers; token: string; accountId: string },
  arrival: Arrival,
) => {
  const email = await withAccount(accountId, async (tx) => {
    await tx
      .update(accountSessions)
      .set({ method: arrival.method })
      .where(eq(accountSessions.token, token));

    const [account] = await tx.select({ email: accounts.email }).from(accounts);

    return account?.email ?? '';
  });

  await arrive(context, { headers, accountId, email });
  await recordPersonalEvent(accountId, 'account.signed_in', { method: arrival.how });

  return { personal: true as const };
};

/** The sign-in's second step, as the token the browser sends back with a code. */
const challengeOf = async (headers: Headers, accountId: string, method: string | null) => {
  const { cookie, value } = signedCookie(headers, await factorCookieName());

  return {
    pending: value,
    answer: {
      twoFactorRequired: true as const,
      challenge: await signJwt(
        { cookie, method },
        { ...CHALLENGE, subject: accountId, expiresInSeconds: 300 },
      ),
    },
  };
};

/**
 * Finishes a first step that was right (`signedIn` is Better Auth's answer to it): the session,
 * or the second step for a person who turned it on. `before` runs ahead of both.
 */
export const enter = async (
  context: CoreContext,
  accountId: string,
  arrival: Arrival,
  signedIn: Awaited<Answer>,
  before?: (kept: { token?: string; challenge?: string }) => Promise<unknown>,
) => {
  const { headers, response } = signedIn;
  const session = SignedIn.safeParse(response).data;

  if (session) {
    await before?.({ token: session.token });

    return open(context, { headers, token: session.token, accountId }, arrival);
  }

  const { pending, answer } = await challengeOf(headers, accountId, arrival.method);

  await before?.({ challenge: pending });

  return answer;
};

/** Signs in an account whose person something other than Better Auth proved. */
export const enterAs = async (context: CoreContext, accountId: string, arrival: Arrival) =>
  enter(
    context,
    accountId,
    arrival,
    await auth().api.signInAs({ body: { accountId }, returnHeaders: true }),
  );

/** Whose second step a challenge is; null for a member's challenge, or an expired one. */
export const pendingSignIn = async (challenge: string) => {
  const claims = await verifyJwt(challenge, Challenge, CHALLENGE).catch(() => null);

  if (!claims) return null;

  return {
    accountId: claims.sub,
    headers: new Headers({ cookie: `${await factorCookieName()}=${claims.cookie}` }),
    /** Finishes the sign-in with Better Auth's answer to the code. */
    finish: async (context: CoreContext, how: string, asked: Answer) => {
      const { headers, response } = await answered(asked);
      const { token } = SignedIn.parse(response);

      return open(
        context,
        { headers, token, accountId: claims.sub },
        { method: claims.method, how },
      );
    },
  };
};
