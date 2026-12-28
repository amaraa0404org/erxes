import { accounts, accountSessions, withSystem } from '@erxes/core-db';
import { and, eq, gt, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Person } from '~/http/accountSession';
import { MAX_SESSION_SECONDS } from '~/http/session';
import { safeEqual, sha256 } from '~/lib/crypto';
import { keep, take } from './onceRows';

/** erxes itself, among the sites a sign-in server signs in to. */
export const ERXES = 'erxes';

const CODE_SECONDS = 60;
const KIND = 'sign-in-code';

const Code = z.object({
  /** The site it is for, and the page there it goes to. */
  app: z.string(),
  redirectUri: z.string(),
  /** PKCE (S256): who started this sign-in can show what it was made from. */
  challenge: z.string(),
  accountId: z.string(),
  sessionId: z.string(),
  /** They pressed Join on the invitation this sign-in is for. */
  joined: z.boolean(),
});

type Code = z.infer<typeof Code>;

/** What a verifier's PKCE challenge is. */
export const challengeOf = (verifier: string) => sha256(verifier, 'base64url');

/** A code that says who is signed in here, for one site: once, within a minute. */
export const issueCode = (
  { accountId, sessionId }: Person,
  to: Pick<Code, 'app' | 'redirectUri' | 'challenge' | 'joined'>,
) => keep(KIND, { ...to, accountId, sessionId } satisfies Code, CODE_SECONDS);

export interface Redeemed {
  accountId: string;
  email: string;
  emailVerified: boolean;
  fullName: string | null;
  username: string | null;
  avatarUrl: string | null;
  method: string | null;
  /** The session the code came from, whose family the new one joins. */
  parentId: string;
  startedAt: Date;
  confirmedAt: Date | null;
  joined: boolean;
}

/** Whether the code was made for this site, this page and whoever started this sign-in. */
const fits = (code: Code, asked: { app: string; redirectUri: string; verifier: string }) =>
  code.app === asked.app &&
  code.redirectUri === asked.redirectUri &&
  safeEqual(code.challenge, challengeOf(asked.verifier));

/**
 * Who a code is about, used up whatever comes of it; null when it isn't for this site and this
 * sign-in, or its person signed out meanwhile.
 */
export const redeemCode = async (
  code: string,
  asked: { app: string; redirectUri: string; verifier: string },
): Promise<Redeemed | null> => {
  const issued = await take(KIND, code, Code);

  if (!issued || !fits(issued, asked)) return null;

  const [row] = await withSystem('redeem a sign-in code', (tx) =>
    tx
      .select({
        email: accounts.email,
        emailVerified: accounts.emailVerified,
        fullName: accounts.fullName,
        username: accounts.username,
        avatarUrl: accounts.avatarUrl,
        method: accountSessions.method,
        startedAt: accountSessions.createdAt,
        confirmedAt: accountSessions.confirmedAt,
      })
      .from(accountSessions)
      .innerJoin(accounts, eq(accounts.id, accountSessions.accountId))
      .where(
        and(
          eq(accountSessions.id, issued.sessionId),
          eq(accountSessions.accountId, issued.accountId),
          gt(accountSessions.expiresAt, sql`now()`),
          gt(accountSessions.createdAt, new Date(Date.now() - MAX_SESSION_SECONDS * 1000)),
        ),
      )
      .limit(1),
  );

  return row
    ? { ...row, accountId: issued.accountId, parentId: issued.sessionId, joined: issued.joined }
    : null;
};
