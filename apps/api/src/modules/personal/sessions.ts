import {
  accountCodes,
  accountSessions,
  accountVerifications,
  type Transaction,
  withAccount,
} from '@erxes/core-db';
import { desc, gt, lt, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { recordAccountEvent } from './activity';
import type { Person } from './session';
import { endFamily } from './sessionFamily';

/** The browsers the person is signed in on, this one first. */
export const listSessions = async (person: Person) => {
  const rows = await withAccount(person.accountId, (tx) =>
    tx
      .select()
      .from(accountSessions)
      .where(gt(accountSessions.expiresAt, new Date()))
      .orderBy(desc(accountSessions.updatedAt)),
  );

  // Each browser once, by the session used last there.
  const browsers = Map.groupBy(rows, (row) => row.parentId ?? row.id);

  return [...browsers.values()]
    .flatMap((sessions) => {
      const current = sessions.find((row) => row.id === person.sessionId);
      const shown = current ?? sessions[0];

      return shown ? [{ ...shown, current: current !== undefined }] : [];
    })
    .toSorted((one, other) => Number(other.current) - Number(one.current));
};

/** Signs the person out on one of their other browsers. */
export const endSession = (person: Person, id: string) =>
  withAccount(person.accountId, async (tx) => {
    const ended = await endFamily(tx, person.accountId, id);

    // Rolled back: this browser signs out with its own button, which clears its cookie.
    if (!ended.length || ended.some((session) => session.id === person.sessionId))
      throw fail('NOT_FOUND', 'That browser is signed out already');

    await recordAccountEvent(tx, person.accountId, 'account.sessions_ended');
  });

/** What no sign-in can use any more: ended sessions, used-up proofs and counts of codes. */
export const pruneAccountSignIns = async (tx: Transaction) => {
  await tx.delete(accountSessions).where(lt(accountSessions.expiresAt, sql`now()`));
  await tx.delete(accountVerifications).where(lt(accountVerifications.expiresAt, sql`now()`));
  await tx
    .delete(accountCodes)
    .where(lt(accountCodes.windowStartedAt, sql`now() - interval '1 day'`));
};
