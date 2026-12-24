import { httpOf, type CoreContext } from '~/orpc';
import { startAccountSession } from '~/http/accountSession';
import type { Login } from './accounts';
import { recordPersonalEvent } from './activity';
import { claimMembers } from './membership';
import { challengeFor } from './security';

interface Arrival {
  /** The sign-in method they came through; null for a password or an emailed code. */
  method: string | null;
  /** What the account's activity shows. */
  how: string;
}

/** Signs a proved person in on this browser, with every workspace their email belongs to. */
export const startSession = async (
  context: CoreContext,
  account: { accountId: string; email: string; sessionVersion: number },
  arrival: Arrival,
) => {
  const { req, res } = httpOf(context);

  await claimMembers(account.accountId, account.email);
  await startAccountSession(req, res, {
    accountId: account.accountId,
    version: account.sessionVersion,
    method: arrival.method,
  });
  await recordPersonalEvent(account.accountId, 'account.signed_in', { method: arrival.how });

  return { personal: true as const };
};

/** The first step was right: the session, or the second step when the person turned it on. */
export const enter = async (context: CoreContext, login: Login, arrival: Arrival) =>
  (await challengeFor(login, arrival.method)) ?? startSession(context, login, arrival);
