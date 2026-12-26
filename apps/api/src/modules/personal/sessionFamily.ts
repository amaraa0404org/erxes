import { accountSessions, type Transaction } from '@erxes/core-db';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import { config } from '~/config';

/**
 * One browser's sessions: the one at the sign-in server and those of erxes and the other sites it
 * signed in to (`parentId`). They end together. Where people sign in at erxes itself, a session is
 * a family of its own.
 */

/** What the server at this address marks its own sessions with; null for erxes. */
export const ownApp = () => (config.signInServer.home ? 'id' : null);

/** The session a family is known by, in SQL. */
export const familyId = sql<string>`coalesce(${accountSessions.parentId}, ${accountSessions.id})`;

/** The family of the session `where` finds, in SQL. */
export const familyOf = (where: SQL) =>
  sql`(select coalesce(one.parent_id, one.id) from ${accountSessions} one where ${where})`;

/** Ends every session of the browser that `sessionId` belongs to. */
export const endFamily = (tx: Transaction, accountId: string, sessionId: string) =>
  tx
    .delete(accountSessions)
    .where(
      and(
        eq(accountSessions.accountId, accountId),
        eq(familyId, familyOf(sql`one.id = ${sessionId}`)),
      ),
    )
    .returning({ id: accountSessions.id });

/** A session in use keeps the one it came from alive too, so the next site opens without a password. */
export const renewParent = (tx: Transaction, parentId: string, expiresAt: Date) =>
  tx
    .update(accountSessions)
    .set({ expiresAt, updatedAt: sql`now()` })
    .where(eq(accountSessions.id, parentId));

interface Former {
  sessionId: string;
  parentId: string | null;
  startedAt: Date;
}

/**
 * `token`'s new session takes the place of `former` in its browser. What confirmed that one counts
 * no more: from now on it takes the second step.
 */
export const takePlace = async (tx: Transaction, former: Former, token: string) => {
  const [session] = await tx
    .update(accountSessions)
    .set({
      app: ownApp(),
      parentId: former.parentId,
      createdAt: former.startedAt,
      confirmedAt: null,
    })
    .where(eq(accountSessions.token, token))
    .returning({ id: accountSessions.id });

  if (!session) throw new Error('a session was replaced by one that is not there');

  await tx
    .update(accountSessions)
    .set({ parentId: session.id })
    .where(eq(accountSessions.parentId, former.sessionId));
};
