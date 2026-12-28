import type { coreContract } from '@erxes/core-contract';
import { accountEvents, perHost, withAccount, withSystem } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { and, eq, sql } from 'drizzle-orm';
import { methodClaiming } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { fixedWindow } from '~/http/rateLimit';
import { isCurrentPasswordHash, sha256 } from '~/lib/crypto';
import type { CoreContext } from '~/orpc';
import { invalidCredentials } from '../auth/signInAccounts';
import { lockedOut } from '../auth/twoFactor.service';
import { accountByEmail, changePassword, keepPassword, normalEmail } from './accounts';
import { recordPersonalEvent } from './activity';
import { auth } from './betterAuth';
import { answered, refusalOf } from './betterAuthErrors';
import { sendAccountCode, withCode } from './codes';
import { enter } from './enter';
import { takeOver } from './provenEmail';

type Inputs = InferContractRouterInputs<typeof coreContract>['personal'];

/** Where the browser goes when this email signs in elsewhere, or null. */
export const elsewhere = async (email: string) => {
  const method = await methodClaiming(normalEmail(email));

  return method?.kind === 'redirect'
    ? { redirect: `/core/v1/sign-in/${method.id}?email=${encodeURIComponent(email)}` }
    : null;
};

/** An email its company signs in comes in no other way. */
export const refuseClaimed = async (email: string) => {
  if (await methodClaiming(email)) {
    throw fail('SIGN_IN_UNAVAILABLE', "This email signs in through its company's own sign-in");
  }
};

export const startWithCode = async (email: string) => {
  const redirect = await elsewhere(email);

  if (redirect) return redirect;

  await sendAccountCode(email);

  return { ok: true as const };
};

/** 10 wrong passwords in 15 minutes stop password sign-in; an emailed code still works. */
export const assertNotLocked = async (accountId: string) => {
  const [recent] = await withAccount(accountId, (tx) =>
    tx
      .select({ failures: sql<number>`count(*)::int` })
      .from(accountEvents)
      .where(
        and(
          eq(accountEvents.action, 'account.sign_in_failed'),
          sql`${accountEvents.createdAt} > now() - interval '15 minutes'`,
        ),
      ),
  );

  if ((recent?.failures ?? 0) >= 10) throw lockedOut();
};

const strangers = perHost(() => fixedWindow({ windowSeconds: 15 * 60, max: 10 }));

/** An email with no account locks as one with an account does: the answer never tells which it is. */
const countStranger = async (email: string) => {
  if ((await strangers.get()(`password:${sha256(email)}`)) !== null) throw lockedOut();
};

/** Signs a person in with their account's password. */
export const signInWithPassword = async (
  context: CoreContext,
  input: { email: string; password: string },
) => {
  const email = normalEmail(input.email);
  const known = await accountByEmail(email);

  await (known ? assertNotLocked(known.id) : countStranger(email));

  const signedIn = await answered(
    auth.get().api.signInEmail({ body: { email, password: input.password }, returnHeaders: true }),
  ).catch(async (error: unknown) => {
    if (known && refusalOf(error) === 'INVALID_EMAIL_OR_PASSWORD') {
      await recordPersonalEvent(known.id, 'account.sign_in_failed', { method: 'password' });
    }

    throw error;
  });

  if (!known) throw invalidCredentials();

  // An older format (one moved from another erxes) is kept as argon2id from now on.
  if (known.passwordHash && !isCurrentPasswordHash(known.passwordHash)) {
    await keepPassword(known.id, input.password);
  }

  return enter(context, known.id, { method: null, how: 'password' }, signedIn);
};

/** The emailed code was typed: signs in, signs up, or replaces a forgotten password. */
export const verifyCode = async (context: CoreContext, input: Inputs['verify']) => {
  const { email, code, newPassword } = input;

  await refuseClaimed(email);

  const before = await accountByEmail(email);

  const signedIn = await withCode(email, () =>
    auth.get().api.signInEmailOTP({ body: { email, otp: code }, returnHeaders: true }),
  );

  const account = await accountByEmail(email);

  if (!account) throw new Error('a code signed in an account that is not there');

  return enter(
    context,
    account.id,
    { method: null, how: 'emailed code' },
    signedIn,
    // The mailbox stands in for the old password, never for the second factor.
    async (kept) => {
      if (before?.emailVerified === false) {
        await withSystem('a mailbox proved', (tx) => takeOver(tx, account.id, kept));
      }

      if (!newPassword) return;

      await changePassword(account.id, newPassword, kept);
      await recordPersonalEvent(account.id, 'account.password_changed', {
        method: 'emailed code',
      });
    },
  );
};
