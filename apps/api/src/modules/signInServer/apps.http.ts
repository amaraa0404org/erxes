import { accounts, accountSessions, newId, withAccount, withSystem } from '@erxes/core-db';
import { and, eq, gt, sql } from 'drizzle-orm';
import express, { type Request, Router } from 'express';
import { importJWK, jwtVerify } from 'jose';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { MAX_SESSION_SECONDS, RENEW_AFTER_SECONDS } from '~/http/session';
import { randomToken } from '~/lib/crypto';
import { sessionExpiry } from '../personal/betterAuth';
import { endFamily, renewParent } from '../personal/sessionFamily';
import { redeemCode, type Redeemed } from './codes';
import { provenAt } from './freshSignIn';
import { pictureOf } from './picture.http';

/**
 * What the servers of other sites (`SIGN_IN_APPS`) call: they trade a code for the person and a
 * session, ask now and then whether it holds, and end it. Each signs its calls with its own key
 * (`private_key_jwt`, RFC 7523), so there is no secret to share.
 */

const Assertion = z.object({
  client_id: z.string(),
  client_assertion_type: z.literal('urn:ietf:params:oauth:client-assertion-type:jwt-bearer'),
  client_assertion: z.string().max(4000),
});

const refused = () => fail('UNAUTHORIZED', "This site isn't known here, or its key is another one");

/** The site calling, proved with its key. */
const callerOf = async (req: Request) => {
  const claimed = Assertion.safeParse(req.body).data;
  const app = claimed && new Map(Object.entries(config.signInServer.apps)).get(claimed.client_id);

  if (!app) throw refused();

  const { client_id: id, client_assertion: assertion } = claimed;

  try {
    await jwtVerify(assertion, await importJWK(app.key, 'ES256'), {
      algorithms: ['ES256'],
      issuer: id,
      subject: id,
      audience: config.app.url,
      maxTokenAge: '60s',
      clockTolerance: 5,
    });
  } catch {
    throw refused();
  }

  return id;
};

type Named = Pick<Redeemed, 'email' | 'emailVerified' | 'fullName' | 'username' | 'avatarUrl'>;

/** What a site learns of its person. */
const personFor = (id: string, { avatarUrl, ...person }: Named) => ({
  id,
  email: person.email,
  emailVerified: person.emailVerified,
  fullName: person.fullName,
  username: person.username,
  picture: pictureOf(id, avatarUrl),
});

const Trade = z.object({
  grant_type: z.literal('authorization_code'),
  code: z.string().max(200),
  redirect_uri: z.string(),
  code_verifier: z.string().min(43).max(128),
});

const invalidCode = () => fail('CHALLENGE_EXPIRED', 'That sign-in is over: start again');

const trade = async (req: Request) => {
  const app = await callerOf(req);
  const asked = Trade.safeParse(req.body).data;

  const person =
    asked &&
    (await redeemCode(asked.code, {
      app,
      redirectUri: asked.redirect_uri,
      verifier: asked.code_verifier,
    }));

  if (!person) throw invalidCode();

  const { accountId, method, parentId, startedAt } = person;
  const session = { token: randomToken(32), expiresAt: sessionExpiry() };

  await withAccount(accountId, (tx) =>
    tx
      .insert(accountSessions)
      .values({ id: newId(), app, method, parentId, createdAt: startedAt, ...session }),
  );

  return {
    person: personFor(accountId, person),
    session: session.token,
    // As OpenID Connect has it: when they last proved who they are, in seconds.
    auth_time: Math.floor(provenAt(person).getTime() / 1000),
  };
};

const Held = z.object({ session: z.string().max(200) });

/** The live session a site holds, with its person. */
const heldBy = async (req: Request) => {
  const app = await callerOf(req);
  const held = Held.safeParse(req.body).data;

  const [row] = held
    ? await withSystem('a session of another site', (tx) =>
        tx
          .select({
            id: accountSessions.id,
            parentId: accountSessions.parentId,
            usedAt: accountSessions.updatedAt,
            accountId: accounts.id,
            person: {
              email: accounts.email,
              emailVerified: accounts.emailVerified,
              fullName: accounts.fullName,
              username: accounts.username,
              avatarUrl: accounts.avatarUrl,
            },
          })
          .from(accountSessions)
          .innerJoin(accounts, eq(accounts.id, accountSessions.accountId))
          .where(
            and(
              eq(accountSessions.token, held.session),
              eq(accountSessions.app, app),
              gt(accountSessions.expiresAt, sql`now()`),
              gt(accountSessions.createdAt, new Date(Date.now() - MAX_SESSION_SECONDS * 1000)),
            ),
          )
          .limit(1),
      )
    : [];

  return row ?? null;
};

const check = async (req: Request) => {
  const session = await heldBy(req);

  if (!session) throw fail('SESSION_ENDED', 'They signed out');

  const { id, accountId, parentId, person, usedAt } = session;

  if (Date.now() - usedAt.getTime() > RENEW_AFTER_SECONDS * 1000) {
    const expiresAt = sessionExpiry();

    await withAccount(accountId, async (tx) => {
      await tx
        .update(accountSessions)
        .set({ expiresAt, updatedAt: sql`now()` })
        .where(eq(accountSessions.id, id));

      if (parentId) await renewParent(tx, parentId, expiresAt);
    });
  }

  return { person: personFor(accountId, person) };
};

const end = async (req: Request) => {
  const session = await heldBy(req);

  if (session) {
    const { id, accountId } = session;

    await withAccount(accountId, (tx) => endFamily(tx, accountId, id));
  }

  return { ok: true };
};

export const appsRouter = Router();

appsRouter.use(express.urlencoded({ extended: false, limit: '16kb' }));

const answer =
  (work: (req: Request) => Promise<unknown>): express.RequestHandler =>
  async (req, res) => {
    res.json(await work(req));
  };

appsRouter.post('/token', answer(trade));

appsRouter.post('/session', answer(check));

appsRouter.post('/session/end', answer(end));
