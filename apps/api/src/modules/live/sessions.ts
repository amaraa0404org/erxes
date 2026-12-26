import { accountSessions, readAsSystem } from '@erxes/core-db';
import { and, gt, inArray } from 'drizzle-orm';
import type { Person } from '~/http/accountSession';

/** What a stream keeps of the session it opened with. */
export type Session = Pick<Person, 'accountId' | 'sessionId' | 'endsAt'>;

/** Which of these sessions still sign their person in. */
export const livingSessions = async (sessions: Session[]) => {
  const ids = sessions.flatMap(({ sessionId, endsAt }) =>
    endsAt.getTime() > Date.now() ? [sessionId] : [],
  );

  if (ids.length === 0) return new Set<string>();

  const rows = await readAsSystem('live updates: sessions', (tx) =>
    tx
      .select({ id: accountSessions.id })
      .from(accountSessions)
      .where(and(inArray(accountSessions.id, ids), gt(accountSessions.expiresAt, new Date()))),
  );

  return new Set(rows.map(({ id }) => id));
};
