import { accountCodes, withSystem } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { lockKeys } from '~/lib/locks';
import { logger } from '~/logger';
import { auth, CODE_MINUTES } from './betterAuth';
import { answered, refusalOf, wrongEmailedCode } from './betterAuthErrors';
import { canEmailCodes, deliverCode } from './codeEmail';

const MAX_PER_HOUR = 5;
const RESEND_SECONDS = 30;

const log = logger.child({ component: 'account codes' });

/** Counts a code to this address; false when one went out a moment ago, which still works. */
const countCode = (email: string) =>
  withSystem('count an account code', async (tx) => {
    await lockKeys(tx, [`account-code:${email}`]);

    const [last] = await tx
      .select({
        sent: accountCodes.sent,
        justSent: sql<boolean>`coalesce(${accountCodes.sentAt} > now() - make_interval(secs => ${RESEND_SECONDS}), false)`,
        sameHour: sql<boolean>`${accountCodes.windowStartedAt} > now() - interval '1 hour'`,
      })
      .from(accountCodes)
      .where(eq(accountCodes.email, email));

    if (last?.justSent) return false;

    if (last?.sameHour && last.sent >= MAX_PER_HOUR) {
      throw fail('TOO_MANY_CODES', 'Too many codes for this email: try again in an hour');
    }

    const row = {
      sent: last?.sameHour ? last.sent + 1 : 1,
      sentAt: sql`now()`,
      ...(last?.sameHour ? {} : { windowStartedAt: sql`now()` }),
    };

    await tx
      .insert(accountCodes)
      .values({ email, ...row })
      .onConflictDoUpdate({ target: accountCodes.email, set: row });

    return true;
  });

/** The last code is of no more use, so the next one may follow it at once. */
const spent = (email: string) =>
  withSystem('account code used up', (tx) =>
    tx.update(accountCodes).set({ sentAt: null }).where(eq(accountCodes.email, email)),
  );

/** Emails a new code to an address nobody has to have an account for. */
export const sendAccountCode = async (email: string) => {
  if (!canEmailCodes()) {
    throw fail('EMAIL_NOT_CONFIGURED', "This server can't send email: ask whoever runs it");
  }

  if (!(await countCode(email))) return;

  const code = await auth.get().api.createVerificationOTP({ body: { email, type: 'sign-in' } });

  try {
    await deliverCode(email, code, CODE_MINUTES);
  } catch (error) {
    log.error({ err: error }, 'an account code was not sent');
    await spent(email);

    throw fail('EMAIL_NOT_CONFIGURED', "The email couldn't be sent: try again in a moment");
  }
};

/** Runs `use`, which takes the address's code: 400 WRONG_CODE for a wrong, used or expired one. */
export const withCode = async <T>(email: string, use: () => Promise<T>) => {
  try {
    const result = await answered(use());

    await spent(email);

    return result;
  } catch (error) {
    if (refusalOf(error) === 'TOO_MANY_ATTEMPTS') await spent(email);

    throw error;
  }
};

/** Uses the address's code to prove the mailbox, without signing anyone in. */
export const useAccountCode = (email: string, code: string) =>
  withCode(email, async () => {
    const { api, $context } = auth.get();

    // Checking counts a wrong try and leaves a right code in place, whoever's address it is.
    await api
      .checkVerificationOTP({ body: { email, type: 'sign-in', otp: code } })
      .catch((error: unknown) => {
        if (refusalOf(error) !== 'USER_NOT_FOUND') throw error;
      });

    const { internalAdapter } = await $context;

    // Taking it is what makes it work once.
    if (!(await internalAdapter.consumeVerificationValue(`sign-in-otp-${email}`))) {
      throw wrongEmailedCode();
    }
  });
