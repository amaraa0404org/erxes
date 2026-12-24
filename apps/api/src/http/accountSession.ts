import { accountLogins, newId, withAccount } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { config } from '~/config';
import { ACCOUNT_TOKEN, AccountClaims } from '~/http/accountToken';
import { sessionCookieOptions } from '~/http/cookies';
import { readCookies, SESSION_COOKIE } from '~/http/readCookies';
import { MAX_SESSION_SECONDS, RENEW_AFTER_SECONDS } from '~/http/session';
import { signJwt, verifyJwt } from '~/lib/signing';
import { membershipsOf } from '~/modules/personal/membership';

/** The person a browser is signed in as, on a server many organisations share. */
export interface Person {
  accountId: string;
  email: string;
  /** The login's version the cookie was signed at: a new password ends every older session. */
  version: number;
  /** The sign-in method they came through; null for a password or an emailed code. */
  method: string | null;
  /** The same through every renewal of the cookie. */
  sessionId: string;
  /** Unix seconds: when they signed in, when this cookie was made and when it expires. */
  signedInAt: number;
  issuedAt: number;
  expiresAt: number;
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

type SignIn = Pick<Person, 'accountId' | 'version' | 'method'> &
  Partial<Pick<Person, 'sessionId' | 'signedInAt'>>;

/** Signs the person in on this browser, or goes on with the sign-in `signedInAt` started. */
export const startAccountSession = async (req: Request, res: Response, signIn: SignIn) => {
  const now = Math.floor(Date.now() / 1000);
  const signedInAt = signIn.signedInAt ?? now;
  const left = signedInAt + MAX_SESSION_SECONDS - now;

  const workspaces = await membershipsOf(signIn.accountId);

  const token = await signJwt(
    {
      sv: signIn.version,
      sid: signIn.sessionId ?? newId(),
      auth_time: signedInAt,
      method: signIn.method,
      orgs: workspaces.slice(0, ORGS_MAX).map((row) => row.orgId),
    },
    {
      ...ACCOUNT_TOKEN,
      subject: signIn.accountId,
      expiresInSeconds: Math.min(config.auth.sessionHours * 3600, left),
    },
  );

  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
};

/** The account's login while it is at `version`; undefined once a change ended its sessions. */
export const loginAt = async (accountId: string, version: number) => {
  const [login] = await withAccount(accountId, (tx) =>
    tx.select().from(accountLogins).where(eq(accountLogins.sessionVersion, version)).limit(1),
  );

  return login;
};

/** The person an account cookie signs in, or null for any other cookie or an ended session. */
export const personOfCookie = async (req: Request): Promise<Person | null> => {
  const token = readCookies(req.headers.cookie)[SESSION_COOKIE];

  if (!token || !config.auth.multiOrg) return null;

  const claims = await verifyJwt(token, AccountClaims, ACCOUNT_TOKEN).catch(() => null);
  const login = claims && (await loginAt(claims.sub, claims.sv));

  return login
    ? {
        accountId: login.accountId,
        email: login.email,
        version: claims.sv,
        method: claims.method,
        sessionId: claims.sid,
        signedInAt: claims.auth_time,
        issuedAt: claims.iat,
        expiresAt: claims.exp,
      }
    : null;
};

export const personSessionEndsAt = (person: Person) => person.signedInAt + MAX_SESSION_SECONDS;

/** Renews the cookie of a person still working, as member sessions are (`renewSession`). */
export const renewAccountSession = async (req: Request, res: Response, person: Person) => {
  const now = Math.floor(Date.now() / 1000);

  if (now - person.issuedAt < RENEW_AFTER_SECONDS || now >= personSessionEndsAt(person)) return;

  await startAccountSession(req, res, person);
};
