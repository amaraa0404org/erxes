import { accountCodes, type Transaction, withSystem } from '@erxes/core-db';
import { eq, lt, sql } from 'drizzle-orm';
import { createTransport } from 'nodemailer';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { coreKey } from '~/lib/coreKey';
import { hmacSha256, randomInt, safeEqual } from '~/lib/crypto';
import { lockKeys } from '~/lib/locks';
import { logger } from '~/logger';
import { loggedEmails } from '../email/email';
import { renderEmail } from '../email/templates';

const CODE_MINUTES = 10;
const MAX_TRIES = 5;
const MAX_PER_HOUR = 5;
const RESEND_SECONDS = 30;

const log = logger.child({ component: 'account codes' });

/** Whether this server can email a person before any organisation is known. */
export const canEmailCodes = () =>
  config.email.driver === 'log' ? !config.isProduction : Boolean(config.email.smtpUrl);

/** Bound to the address and keyed: a leaked table doesn't give the codes away. */
const hashOf = (email: string, code: string) =>
  hmacSha256(coreKey('account-code'), JSON.stringify([email, code]), 'hex');

const lockEmail = (tx: Transaction, email: string) => lockKeys(tx, [`account-code:${email}`]);

/** Keeps a new code; null when one went out a moment ago, which still works. */
const newCode = (email: string) =>
  withSystem('new account code', async (tx) => {
    await lockEmail(tx, email);

    const [last] = await tx
      .select({
        sent: accountCodes.sent,
        justSent: sql<boolean>`${accountCodes.sentAt} > now() - make_interval(secs => ${RESEND_SECONDS}) and ${accountCodes.expiresAt} > now() and ${accountCodes.tries} < ${MAX_TRIES}`,
        sameHour: sql<boolean>`${accountCodes.windowStartedAt} > now() - interval '1 hour'`,
      })
      .from(accountCodes)
      .where(eq(accountCodes.email, email));

    if (last?.justSent) return null;

    if (last?.sameHour && last.sent >= MAX_PER_HOUR) {
      throw fail('TOO_MANY_CODES', 'Too many codes for this email: try again in an hour');
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');

    const row = {
      codeHash: hashOf(email, code),
      tries: 0,
      sent: last?.sameHour ? last.sent + 1 : 1,
      sentAt: sql`now()`,
      expiresAt: sql`now() + make_interval(mins => ${CODE_MINUTES})`,
      ...(last?.sameHour ? {} : { windowStartedAt: sql`now()` }),
    };

    await tx
      .insert(accountCodes)
      .values({ email, ...row })
      .onConflictDoUpdate({ target: accountCodes.email, set: row });

    return code;
  });

const deliver = async (email: string, code: string) => {
  const { subject, html, text } = renderEmail({
    to: email,
    template: 'sign_in_code',
    data: {
      organization: 'erxes',
      code,
      minutes: CODE_MINUTES,
      subject: `${code} is your erxes code`,
      body: `Enter this code to continue in erxes. It works once, for ${CODE_MINUTES} minutes.\n\nIf you didn't ask for it, ignore this email: nothing changes.`,
    },
  });

  if (config.email.driver === 'log' || !config.email.smtpUrl) {
    loggedEmails.push({ to: email, subject, html, text });
    log.info({ to: email, subject }, 'email (not sent: EMAIL_DRIVER=log)');

    return;
  }

  await createTransport(config.email.smtpUrl).sendMail({
    from: config.email.from,
    to: email,
    subject,
    html,
    text,
  });
};

/** Emails a new code to an address nobody has to have an account for. */
export const sendAccountCode = async (email: string) => {
  if (!canEmailCodes()) {
    throw fail('EMAIL_NOT_CONFIGURED', "This server can't send email: ask whoever runs it");
  }

  const code = await newCode(email);

  if (!code) return;

  try {
    await deliver(email, code);
  } catch (error) {
    log.error({ err: error }, 'an account code was not sent');

    // The next try sends a new code at once, instead of saying one is on its way.
    await withSystem('drop unsent account code', (tx) =>
      tx.delete(accountCodes).where(eq(accountCodes.email, email)),
    );

    throw fail('EMAIL_NOT_CONFIGURED', "The email couldn't be sent: try again in a moment");
  }
};

/** Uses the address's code: 400 WRONG_CODE for a wrong, used or expired one, counting the try. */
export const useAccountCode = async (email: string, code: string) => {
  const right = await withSystem('use account code', async (tx) => {
    await lockEmail(tx, email);

    const [row] = await tx.select().from(accountCodes).where(eq(accountCodes.email, email));

    if (!row || row.tries >= MAX_TRIES || row.expiresAt.getTime() <= Date.now()) return false;

    const matches = safeEqual(row.codeHash, hashOf(email, code));

    await tx
      .update(accountCodes)
      .set(matches ? { expiresAt: sql`now()` } : { tries: row.tries + 1 })
      .where(eq(accountCodes.email, email));

    return matches;
  });

  if (!right) {
    throw fail('WRONG_CODE', "That code doesn't match or has expired: check it or ask for another");
  }
};

/** Codes nobody can use or count any more. */
export const pruneAccountCodes = (tx: Transaction) =>
  tx.delete(accountCodes).where(lt(accountCodes.sentAt, sql`now() - interval '1 day'`));
