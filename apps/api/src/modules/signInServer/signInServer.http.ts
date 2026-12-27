import {
  LANGUAGE_COOKIE,
  orgBasePath,
  ownPage,
  SECURITY_START,
  SIGN_IN_PATH,
  SIGN_IN_START,
} from '@erxes/core-contract/workspacePaths';
import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { signInMethod } from '~/extensions/extensions';
import { personOfCookie, rememberWorkspaces } from '~/http/accountSession';
import { MAX_SESSION_SECONDS } from '~/http/session';
import { randomToken } from '~/lib/crypto';
import { auth } from '../personal/betterAuth';
import { keepConfirmed } from '../personal/confirm';
import { arrive } from '../personal/enter';
import { joinInvitation } from '../personal/spaces';
import { comeBack, leave } from './attempts';
import { challengeOf, ERXES, issueCode, redeemCode, type Redeemed } from './codes';
import { provenAt } from './freshSignIn';
import { invitationIn, leaveHint } from './hints';
import { BRIDGE, ERXES_CALLBACK, withQuery } from './pages';

/**
 * erxes's side of signing in at a server of its own (`SIGN_IN_URL`): people leave for it with a
 * `state` only their browser can bring back, and come back with a code core redeems for a session.
 */

const KIND = 'sign-in-start';

/** Marks a sign-in core started a second time by itself: it isn't started a third. */
const AGAIN = 'again.';

const Going = z.object({
  next: z.string(),
  verifier: z.string(),
  /** The account signed in here that went to prove it is them. */
  proving: z.string().optional(),
});

const StartQuery = z.object({
  next: z.string().max(8000).optional(),
  lang: z.string().max(20).optional(),
  again: z.literal('1').optional(),
  /** To prove it is them, though they are signed in: before what can't be undone at once. */
  fresh: z.literal('1').optional(),
});

const Returned = z.object({
  code: z.string().max(200),
  state: z.string().max(200),
  lang: z.string().max(20).optional(),
});

const PROBLEM = "Signing in didn't work. Try again.";

const ownAddress = (page: string) => `${config.app.url}${page}`;

/** erxes's own sign-in page: with people signing in elsewhere, it only says what went wrong. */
const signInPage = (next: string, problem?: string) => {
  const { pathname, search } = new URL(
    withQuery(ownAddress(SIGN_IN_PATH), { next: next === '/' ? undefined : next, problem }),
  );

  return `${pathname}${search}`;
};

const start = async (req: Request, res: Response) => {
  const query = StartQuery.safeParse(req.query).data ?? {};
  const next = ownPage(query.next ?? '/') ?? '/';
  const { url } = config.signInServer;

  if (!url) return res.redirect(302, signInPage(next));

  const person = await personOfCookie(req);

  if (person && !query.fresh) return res.redirect(302, next);

  const verifier = randomToken(32);
  const state = `${query.again ? AGAIN : ''}${randomToken(32)}`;

  const going: z.infer<typeof Going> = { next, verifier, proving: person?.accountId };

  await leave(req, res, KIND, going, state);

  return res.redirect(
    302,
    withQuery(`${url}/authorize`, {
      client_id: ERXES,
      response_type: 'code',
      redirect_uri: ownAddress(ERXES_CALLBACK),
      state,
      code_challenge: challengeOf(verifier),
      code_challenge_method: 'S256',
      prompt: person ? 'login' : undefined,
      hint: await leaveHint(next),
      ui_locales: query.lang,
    }),
  );
};

/** Joins the workspace they were invited to, once this browser is theirs, and opens it. */
const join = async (req: Request, res: Response, person: Redeemed, token: string) => {
  const { orgId } = await joinInvitation(
    {
      ...person,
      sessionId: person.parentId,
      endsAt: new Date(person.startedAt.getTime() + MAX_SESSION_SECONDS * 1000),
    },
    token,
  );

  await rememberWorkspaces(req, res, person.accountId);

  return `${orgBasePath(orgId)}/`;
};

/** Signs the person in here too, and answers the page to go on to. */
const signIn = async (req: Request, res: Response, person: Redeemed, next: string) => {
  const { accountId, email, method, parentId, startedAt, joined } = person;

  const { headers } = await auth.get().api.carryOn({
    body: { accountId, method, parentId, startedAt },
    returnHeaders: true,
  });

  await arrive({ req, res }, { headers, accountId, email });

  const invitation = joined ? invitationIn(next) : null;

  if (!invitation) return next;

  // Their invitation's own page says why, when it didn't work.
  return join(req, res, person, invitation).catch((error: unknown) => {
    req.log.warn({ err: error }, 'an invitation was not accepted');

    return next;
  });
};

/**
 * Whoever went to prove it is them, and came back as themselves, did: this browser's session here
 * goes on as one that confirmed when they did there. False for anybody else, who signs in.
 */
const proved = async (req: Request, going: z.infer<typeof Going>, came: Redeemed) => {
  const person = await personOfCookie(req);

  if (!person || going.proving !== came.accountId || person.accountId !== came.accountId)
    return false;

  await keepConfirmed(person, provenAt(came));

  return true;
};

const finish = async (req: Request, res: Response) => {
  const { code = '', state = '', lang } = Returned.safeParse(req.query).data ?? {};
  const going = await comeBack(req, KIND, state, Going);

  const person =
    going &&
    (await redeemCode(code, {
      app: ERXES,
      redirectUri: ownAddress(ERXES_CALLBACK),
      verifier: going.verifier,
    }));

  if (person) {
    // For the page to read, once.
    if (lang && /^[a-z]{2}$/.test(lang))
      res.cookie(LANGUAGE_COOKIE, lang, { maxAge: 60_000, sameSite: 'lax', secure: req.secure });

    return res.redirect(
      302,
      (await proved(req, going, person)) ? going.next : await signIn(req, res, person, going.next),
    );
  }

  const next = going?.next ?? '/';

  req.log.warn({ known: going !== null }, 'a sign-in did not come back as it left');

  // Too late, or from a link somebody else opened: once more, as this person's own.
  return res.redirect(
    302,
    state.startsWith(AGAIN)
      ? signInPage(next, PROBLEM)
      : `${SIGN_IN_START}?${new URLSearchParams({
          next,
          again: '1',
          ...(going?.proving && { fresh: '1' }),
        }).toString()}`,
  );
};

const BridgeQuery = z.object({
  state: z.string().max(200),
  code_challenge: z.string().regex(/^[\w-]{43}$/),
});

/**
 * Someone who signed in here before arrives at the sign-in server from another site: it asks who
 * they are, once, so they needn't sign in again. Only that server gets the answer.
 */
const bridge = async (req: Request, res: Response) => {
  const query = BridgeQuery.safeParse(req.query).data;
  const { url } = config.signInServer;

  if (!url || !query) return res.redirect(302, '/');

  const person = await personOfCookie(req);
  const redirectUri = `${url}/bridge`;

  const code =
    person &&
    (await issueCode(person, {
      app: 'id',
      redirectUri,
      challenge: query.code_challenge,
      joined: false,
    }));

  return res.redirect(302, withQuery(redirectUri, { state: query.state, code: code ?? undefined }));
};

const SecurityQuery = z.object({
  back: z.string().max(2000).optional(),
  lang: z.string().max(20).optional(),
});

/** To the person's Password & security page, which is at the sign-in server, and back to `back`. */
const security = async (req: Request, res: Response) => {
  const query = SecurityQuery.safeParse(req.query).data ?? {};
  const { url } = config.signInServer;

  if (!url) return res.redirect(302, '/profile/security');

  const page = new URLSearchParams({
    back: ownAddress(ownPage(query.back ?? '/') ?? '/'),
    ...(query.lang && { lang: query.lang }),
  });

  return res.redirect(
    302,
    withQuery(`${url}/enter`, {
      next: `/security?${page.toString()}`,
      as: (await personOfCookie(req))?.accountId,
      lang: query.lang,
    }),
  );
};

export const signInServerRouter = Router();

signInServerRouter.use([SIGN_IN_START, SECURITY_START, BRIDGE], (_req, res, next) => {
  // Nobody signs in elsewhere here, and an extension has a method of this name.
  if (!config.signInServer.url && signInMethod(ERXES)) {
    next('router');

    return;
  }

  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  next();
});

signInServerRouter.get(SIGN_IN_START, start);

signInServerRouter.get(ERXES_CALLBACK, finish);

signInServerRouter.get(BRIDGE, bridge);

signInServerRouter.get(SECURITY_START, security);
