import { SIGN_IN_PATH } from '@erxes/core-contract/workspacePaths';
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
});

type Authorize = z.infer<typeof Authorize>;

/** Where a site's people may be sent back to; none for a site this server doesn't know. */
const callbacksOf = (app: string) => {
  if (app === ERXES) return [`${config.signInServer.home}${ERXES_CALLBACK}`];

  return new Map(Object.entries(config.signInServer.apps)).get(app)?.callbacks ?? [];
};

/** A request this server answers; anything short of one goes nowhere. */
const requestOf = (req: Request) => {
  const asked = Authorize.safeParse(req.query).data;

  return asked && callbacksOf(asked.client_id).includes(asked.redirect_uri) ? asked : null;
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
    withQuery(`${config.app.url}/authorize`, { ...asked, ...added }),
  );

  return `${pathname}${search}`;
};

const signInPage = (asked: Authorize) =>
  `${SIGN_IN_PATH}?${new URLSearchParams({
    next: again(asked),
    ...(asked.ui_locales ? { lang: asked.ui_locales } : {}),
  }).toString()}`;

const BRIDGED = 'sign-in-bridge';

const Going = z.object({ to: z.string(), verifier: z.string() });

/** Asks erxes, once, who is signed in there: people who signed in before this server was here. */
const askErxes = async (req: Request, res: Response, asked: Authorize) => {
  const verifier = randomToken(32);
  const going: z.infer<typeof Going> = { to: again(asked, { asked: '1' }), verifier };

  return withQuery(`${config.signInServer.home}${BRIDGE}`, {
    state: await leave(req, res, BRIDGED, going),
    code_challenge: challengeOf(verifier),
  });
};

const needsJoin = async ({ hint, joined }: Authorize) =>
  !joined && hint !== undefined && (await readHint(hint)).invitation !== null;

const authorize = async (req: Request, res: Response) => {
  const asked = requestOf(req);

  if (!asked) return res.redirect(302, `${SIGN_IN_PATH}?problem=link`);

  const person = await personOfCookie(req);

  if (!person) {
    // erxes sends only people who aren't signed in there.
    return res.redirect(
      302,
      asked.client_id === ERXES || asked.asked
        ? signInPage(asked)
        : await askErxes(req, res, asked),
    );
  }

  if (!(await greet(person)) || (await needsJoin(asked))) {
    return res.redirect(302, signInPage(asked));
  }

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

/** Someone with nowhere else to go on to. */
authorizeRouter.get('/home', (_req, res) => {
  res.redirect(302, `${config.signInServer.home}/`);
});
