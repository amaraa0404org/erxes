import { accountSessions, withAccount } from '@erxes/core-db';
import { and, eq, gt } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { config } from '~/config';
import { sessionCookieOptions } from '~/http/cookies';
import { readCookies } from '~/http/readCookies';
import { MAX_SESSION_SECONDS } from '~/http/session';
import { WORKSPACES_COOKIE, WORKSPACES_TOKEN } from '~/http/workspacesCookie';
import { signJwt } from '~/lib/signing';
import { auth } from '~/modules/personal/betterAuth';
import { membershipsOf } from '~/modules/personal/membership';
import { endFamily, ownApp, renewParent } from '~/modules/personal/sessionFamily';

/** The person a browser is signed in as, on a server many organisations share. */
export interface Person {
  accountId: string;
  email: string;
  /** False for an account moved here until its person proves the mailbox (`provenEmail.ts`). */
  emailVerified: boolean;
  /** The sign-in method they came through; null for a password or an emailed code. */
  method: string | null;
  /** The same through every renewal of the cookie. */
  sessionId: string;
  /** The session at the sign-in server it came from; null when they signed in here. */
  parentId: string | null;
  startedAt: Date;
  /** When this browser last confirmed it is them; null until it did. */
  confirmedAt: Date | null;
  /** When the sign-in ends, however much it is used: they sign in again after 30 days. */
  endsAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      /** The signed-in person, when the session is their own account's. */
      personal?: Person;
    }
  }
}

/** Most workspaces a cookie names: a browser keeps 4 KB. */
const ORGS_MAX = 50;

/** What Better Auth needs of a request: its cookies. */
export const sessionHeaders = (req: Request) => new Headers({ cookie: req.headers.cookie ?? '' });

/** Sends the browser the cookies Better Auth set. */
export const forwardCookies = (res: Response, headers: Headers) =>
  headers.getSetCookie().forEach((cookie) => res.append('set-cookie', cookie));

/** Tells the browser's next calls which cores serve this person's workspaces. */
export const rememberWorkspaces = async (req: Request, res: Response, accountId: string) => {
  const workspaces = await membershipsOf(accountId);

  const token = await signJwt(
    { orgs: workspaces.slice(0, ORGS_MAX).map((row) => row.orgId) },
    {
      ...WORKSPACES_TOKEN,
      subject: accountId,
      expiresInSeconds: config.auth.sessionHours * 3600,
    },
  );

  res.cookie(WORKSPACES_COOKIE, token, sessionCookieOptions(req));

  return workspaces;
};

/** This browser's calls no longer say which workspaces a person has. */
const forgetWorkspaces = (req: Request, res: Response) => {
  res.clearCookie(WORKSPACES_COOKIE, { ...sessionCookieOptions(req), maxAge: undefined });
};

const readSession = async (req: Request, disableRefresh: boolean) => {
  // Most calls carry another kind of cookie or none: no need to ask.
  if (!config.auth.multiOrg || !readCookies(req.headers.cookie)[config.auth.accountCookie])
    return null;

  const { headers, response } = await auth.get().api.getSession({
    headers: sessionHeaders(req),
    query: { disableRefresh },
    returnHeaders: true,
  });

  if (!response) return null;

  const { session, user } = response;

  // A session of another site is none here, whatever cookie it came in.
  if ((session.app ?? null) !== ownApp()) return null;

  const endsAt = new Date(session.createdAt.getTime() + MAX_SESSION_SECONDS * 1000);

  if (endsAt.getTime() <= Date.now()) return null;

  const person: Person = {
    accountId: user.id,
    email: user.email,
    emailVerified: user.emailVerified,
    method: session.method ?? null,
    sessionId: session.id,
    parentId: session.parentId ?? null,
    startedAt: session.createdAt,
    confirmedAt: session.confirmedAt ?? null,
    endsAt,
  };

  return { person, headers, expiresAt: session.expiresAt };
};

/** The person an account cookie signs in, or null for any other cookie or an ended session. */
export const personOfCookie = async (req: Request) =>
  (await readSession(req, true))?.person ?? null;

/** `personOfCookie`, for a person at work: their session is renewed every quarter hour of use. */
export const personAtWork = async (req: Request, res: Response) => {
  const read = await readSession(req, false);

  if (!read) return null;

  if (read.headers.getSetCookie().length) {
    const { accountId, parentId } = read.person;

    forwardCookies(res, read.headers);

    if (parentId) {
      await withAccount(accountId, (tx) => renewParent(tx, parentId, read.expiresAt));
    }

    await rememberWorkspaces(req, res, accountId);
  }

  return read.person;
};

/** Whether a session opened a while ago still signs its person in. */
export const sessionLives = async ({ accountId, sessionId, endsAt }: Person) => {
  if (endsAt.getTime() <= Date.now()) return false;

  const rows = await withAccount(accountId, (tx) =>
    tx
      .select({ id: accountSessions.id })
      .from(accountSessions)
      .where(and(eq(accountSessions.id, sessionId), gt(accountSessions.expiresAt, new Date()))),
  );

  return rows.length > 0;
};

/** Signs this browser out of the person's account, here and at every site it signed in to. */
export const endAccountSession = async (req: Request, res: Response) => {
  const person = await personOfCookie(req);

  if (person) {
    await withAccount(person.accountId, (tx) => endFamily(tx, person.accountId, person.sessionId));
  }

  const { headers } = await auth
    .get()
    .api.signOut({ headers: sessionHeaders(req), returnHeaders: true });

  forwardCookies(res, headers);
  forgetWorkspaces(req, res);
};
