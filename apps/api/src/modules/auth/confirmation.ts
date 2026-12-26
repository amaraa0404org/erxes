import type { ConfirmWay } from '@erxes/core-contract';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { personLimit } from '~/http/rateLimit';
import { keep, look, take } from '../signInServer/onceRows';

/**
 * Somebody signed in proves once more that it is them before how they sign in changes. It counts
 * for one session (a browser's sign-in at one site) and ends with it.
 */
const KIND = 'confirmed';
const SECONDS = 10 * 60;

/** Everything typed to confirm, right or wrong, whichever way: 10 in 15 minutes for an account. */
export const countConfirming = personLimit('confirm', [{ windowSeconds: 15 * 60, max: 10 }]);

/** `session` names the one session that confirmed. */
export const keepConfirmed = async (session: string) => {
  await forgetConfirmed(session);
  await keep(KIND, true, SECONDS, session);
};

export const hasConfirmed = async (session: string) =>
  (await look(KIND, session, z.literal(true))) !== null;

export const forgetConfirmed = (session: string) => take(KIND, session, z.literal(true));

export const confirmFirst = () => fail('CONFIRM_FIRST', 'Confirm it is you first');

/** 403 NOT_ALLOWED for a way this account doesn't confirm with: a password never stands in for a second factor. */
export const assertWay = (ways: ConfirmWay[], way: ConfirmWay) => {
  if (!ways.includes(way)) throw fail('NOT_ALLOWED', 'This account confirms another way');
};
