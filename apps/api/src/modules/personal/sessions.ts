import {
  accountCodes,
  accountSessions,
  accountVerifications,
  type Transaction,
  withAccount,
} from '@erxes/core-db';
import { desc, gt, lt, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { recordAccountEvent } from './activity';
import { ERXES } from '../signInServer/codes';
import type { Person } from './session';
import { endFamily, ownApp } from './sessionFamily';

type Session = typeof accountSessions.$inferSelect;

/** What a session at the sign-in server's own address is no news about: every browser has one. */
const appsOf = (sessions: Session[]) =>
  config.signInServer.home
    ? [
        ...new Set(sessions.flatMap(({ app }) => (app === ownApp() ? [] : [app ?? ERXES]))),
      ].toSorted()
    : [];

/** One browser, as its session `shown` describes it. */
const browserOf = (person: Person, sessions: Session[]) => {
  const current = sessions.find((row) => row.id === person.sessionId);
  // A site's own server started some of them: the browser is known by one it started itself.
  const shown = current ?? sessions.find((row) => row.userAgent) ?? sessions[0];

  return shown
    ? [
        {
          ...shown,
          current: current !== undefined,
          apps: appsOf(sessions),
          updatedAt: sessions[0]?.updatedAt ?? shown.updatedAt,
        },
      ]
    : [];
};

/** The browsers the person is signed in on, this one first. */
export const listSessions = async (person: Person) => {
  const rows = await withAccount(person.accountId, (tx) =>
    tx
      .select()
      .from(accountSessions)
      .where(gt(accountSessions.expiresAt, new Date()))
      .orderBy(desc(accountSessions.updatedAt)),
  );

  return [...Map.groupBy(rows, (row) => row.parentId ?? row.id).values()]
    .flatMap((sessions) => browserOf(person, sessions))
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
