import { ownPage, SIGN_IN_PATH } from '@erxes/core-contract/workspacePaths';
import { accounts, accountSessions, withAccount } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { forwardCookies, type Person, personOfCookie } from '~/http/accountSession';
import { randomToken } from '~/lib/crypto';
import { auth, sessionExpiry } from '../personal/betterAuth';
import { comeBack, leave } from './attempts';
import { challengeOf, ERXES, issueCode, redeemCode } from './codes';
import { isFreshEnough, withArrival } from './freshSignIn';
import { readHint } from './hints';
import { BRIDGE, ERXES_CALLBACK, withQuery } from './pages';

/**
 * The sign-in server's pages: `/authorize` signs a person in to erxes or another site, as OAuth's
 * code flow with PKCE does, and `/bridge` takes the word of erxes for who they are.
 */

const Authorize = z.object({
  client_id: z.string(),
  redirect_uri: z.string(),
  response_type: z.literal('code'),
  state: z.string().min(8).max(500),
  code_challenge: z.string().regex(/^[\w-]{43}$/),
  code_challenge_method: z.literal('S256'),
  hint: z.string().max(200).optional(),
  ui_locales: z.string().max(100).optional(),
  /** They pressed Join on the invitation. */
  joined: z.literal('1').optional(),
  /** erxes was asked already whether they are signed in there. */
  asked: z.literal('1').optional(),
  /** The site wants a sign-in made for this request, or one from the last `max_age` seconds. */
  prompt: z.literal('login').optional(),
  max_age: z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number)
    .optional(),
  /** `withArrival`, on the way back to this request. */
  since: z.string().max(1000).optional(),
});

type Authorize = z.infer<typeof Authorize>;

/** Where a site's people may be sent back to; none for a site this server doesn't know. */
const callbacksOf = (app: string) => {
  if (app === ERXES) return [`${config.signInServer.home}${ERXES_CALLBACK}`];

  return new Map(Object.entries(config.signInServer.apps)).get(app)?.callbacks ?? [];
};

/** A request this server answers; anything short of one goes nowhere. */
const requestOf = async (req: Request) => {
  const asked = Authorize.safeParse(req.query).data;

  return asked && callbacksOf(asked.client_id).includes(asked.redirect_uri)
    ? withArrival(asked)
    : null;
};

/** Keeps the session of a person who came by; false while they haven't said who they are. */
const greet = ({ accountId, sessionId }: Person) =>
  withAccount(accountId, async (tx) => {
    await tx
      .update(accountSessions)
      .set({ expiresAt: sessionExpiry(), updatedAt: sql`now()` })
      .where(eq(accountSessions.id, sessionId));

    const [account] = await tx.select({ fullName: accounts.fullName }).from(accounts);

    return Boolean(account?.fullName);
  });

/** This same request, to come back to. */
const again = (asked: Authorize, added: Partial<Authorize> = {}) => {
  const { pathname, search } = new URL(
    withQuery(`${config.app.url}/authorize`, {
      ...asked,
      ...added,
      max_age: asked.max_age?.toString(),
    }),
  );

  return `${pathname}${search}`;
};

/** A page of this server that comes back to this request when it is done. */
const pageFor = (page: string, asked: Authorize) =>
  `${page}?${new URLSearchParams({
    next: again(asked),
    ...(asked.ui_locales ? { lang: asked.ui_locales } : {}),
  }).toString()}`;

/** Where somebody signed in here confirms it is them. */
const CONFIRM_PATH = '/confirm';

const BRIDGED = 'sign-in-bridge';

const Going = z.object({ to: z.string(), verifier: z.string() });

/**
 * Asks erxes, once, who is signed in there: people who signed in before this server was here. They
 * come back to the page `to`.
 */
const askErxes = async (req: Request, res: Response, to: string) => {
  const verifier = randomToken(32);
  const going: z.infer<typeof Going> = { to, verifier };

  return withQuery(`${config.signInServer.home}${BRIDGE}`, {
    state: await leave(req, res, BRIDGED, going),
    code_challenge: challengeOf(verifier),
  });
};

const needsJoin = async ({ hint, joined }: Authorize) =>
  !joined && hint !== undefined && (await readHint(hint)).invitation !== null;

const authorize = async (req: Request, res: Response) => {
  const asked = await requestOf(req);

  if (!asked) return res.redirect(302, `${SIGN_IN_PATH}?problem=link`);

  const person = await personOfCookie(req);

  if (!person) {
    // erxes sends only people who aren't signed in there.
    return res.redirect(
      302,
      asked.client_id === ERXES || asked.asked
        ? pageFor(SIGN_IN_PATH, asked)
        : await askErxes(req, res, again(asked, { asked: '1' })),
    );
  }

  if (!(await greet(person)) || (await needsJoin(asked))) {
    return res.redirect(302, pageFor(SIGN_IN_PATH, asked));
  }

  if (!(await isFreshEnough(asked, person))) return res.redirect(302, pageFor(CONFIRM_PATH, asked));

  const code = await issueCode(person, {
    app: asked.client_id,
    redirectUri: asked.redirect_uri,
    challenge: asked.code_challenge,
    joined: asked.joined !== undefined,
  });

  return res.redirect(
    302,
    withQuery(asked.redirect_uri, {
      code,
      state: asked.state,
      // erxes goes on in the language they read here.
      lang: asked.client_id === ERXES ? asked.ui_locales : undefined,
    }),
  );
};

const Returned = z.object({ state: z.string().max(200), code: z.string().max(200).optional() });

/** Back from erxes: the person signed in there is signed in here too, as one browser. */
const bridge = async (req: Request, res: Response) => {
  const { state = '', code } = Returned.safeParse(req.query).data ?? {};
  const going = await comeBack(req, BRIDGED, state, Going);

  if (!going) return res.redirect(302, '/');

  const person =
    code &&
    (await redeemCode(code, {
      app: 'id',
      redirectUri: `${config.app.url}/bridge`,
      verifier: going.verifier,
    }));

  if (person) {
    const { accountId, method, startedAt, parentId: sessionId } = person;

    const { headers, response } = await auth.get().api.carryOn({
      body: { accountId, method, startedAt, parentId: null },
      returnHeaders: true,
    });

    await withAccount(accountId, (tx) =>
      tx
        .update(accountSessions)
        .set({ parentId: response.id })
        .where(eq(accountSessions.id, sessionId)),
    );
    forwardCookies(res, headers);
  }

  return res.redirect(302, going.to);
};

export const authorizeRouter = Router();

authorizeRouter.get('/authorize', authorize);

authorizeRouter.get('/bridge', bridge);

const Enter = z.object({
  /** A page of this server. */
  next: z.string().max(4000).default('/'),
  /** Whose page it is, for erxes: somebody else may be signed in here. */
  as: z.string().max(100).optional(),
  lang: z.string().max(20).optional(),
  asked: z.literal('1').optional(),
});

type Enter = z.infer<typeof Enter>;

const enterPage = ({ next, as, lang }: Enter) =>
  `/enter?${new URLSearchParams({ next, asked: '1', ...(as && { as }), ...(lang && { lang }) }).toString()}`;

/** To a page of this server that needs somebody signed in, as whoever erxes knows them to be. */
const enter = async (req: Request, res: Response) => {
  const asked = Enter.safeParse(req.query).data ?? Enter.parse({});
  const person = await personOfCookie(req);
  const isThem = person !== null && (!asked.as || asked.as === person.accountId);

  if (!isThem && !asked.asked) {
    return res.redirect(302, await askErxes(req, res, enterPage(asked)));
  }

  if (person && (await greet(person))) return res.redirect(302, ownPage(asked.next) ?? '/');

  return res.redirect(
    302,
    `${SIGN_IN_PATH}?${new URLSearchParams({
      next: enterPage(asked),
      ...(asked.lang && { lang: asked.lang }),
    }).toString()}`,
  );
};

authorizeRouter.get('/enter', enter);

/** The sites people come from: erxes and the ones that sign in here. */
const isKnownSite = (origin: string) =>
  [
    config.signInServer.home ?? '',
    ...Object.values(config.signInServer.apps).flatMap(({ callbacks }) => callbacks),
  ].some((address) => URL.parse(address)?.origin === origin);

/** Back to the page `to` of a site they came from, or to erxes. */
authorizeRouter.get('/home', (req, res) => {
  const to = typeof req.query.to === 'string' ? URL.parse(req.query.to) : null;

  res.redirect(302, to && isKnownSite(to.origin) ? to.href : `${config.signInServer.home}/`);
});
