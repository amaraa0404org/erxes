import { type Db, readAsSystem, usedTokens, withSystem } from '@erxes/core-db';
import { eq, exists, inArray, sql } from 'drizzle-orm';

const nameOf = (sessionId: string) => `session:${sessionId}`;

/** Whether a member signed this session out, for a query that reads the member anyway. */
export const hasEnded = (tx: Db, sessionId: string) =>
  sql<boolean>`${exists(
    tx
      .select({ one: sql`1` })
      .from(usedTokens)
      .where(eq(usedTokens.jti, nameOf(sessionId))),
  )}`;

/** Which of these sessions a member signed out. */
export const endedAmong = async (sessionIds: string[]) => {
  if (sessionIds.length === 0) return new Set<string>();

  const rows = await readAsSystem('live updates: sessions signed out', (tx) =>
    tx
      .select({ jti: usedTokens.jti })
      .from(usedTokens)
      .where(inArray(usedTokens.jti, sessionIds.map(nameOf))),
  );

  const ended = new Set(rows.map(({ jti }) => jti));

  return new Set(sessionIds.filter((id) => ended.has(nameOf(id))));
};

/**
 * Ends a member's session wherever a browser still holds it: the same one may be open at an address
 * the workspace had before. `until` is when it would have ended by itself.
 */
export const endForGood = (sessionId: string, until: Date) =>
  withSystem('sign out', (tx) =>
    tx
      .insert(usedTokens)
      .values({ jti: nameOf(sessionId), expiresAt: until })
      .onConflictDoNothing(),
  );
