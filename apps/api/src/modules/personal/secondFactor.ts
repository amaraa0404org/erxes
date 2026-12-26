import type { coreContract } from '@erxes/core-contract';
import {
  accounts,
  accountTwoFactors,
  accountVerifications,
  newId,
  type Transaction,
  withSystem,
} from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { eq, sql } from 'drizzle-orm';
import { Secret } from 'otpauth';
import { symmetricEncrypt } from 'better-auth/crypto';
import { config } from '~/config';
import { forwardCookies, sessionHeaders } from '~/http/accountSession';
import { fail } from '~/http/errors';
import { coreKey } from '~/lib/coreKey';
import { hmacSha256, randomToken } from '~/lib/crypto';
import { type CoreContext, httpOf } from '~/orpc';
import { otpauthUri } from '../auth/totp';
import { newRecoveryCodes } from '../auth/twoFactor.service';
import { endOtherSessions } from './accounts';
import { recordPersonalEvent } from './activity';
import { auth } from './betterAuth';
import { answered, refusalOf } from './betterAuthErrors';
import { pendingSignIn, tokenIn } from './enter';
import { type Person, personOf } from './session';
import { takePlace } from './sessionFamily';
import { assertNotLocked } from './signIn';

interface Factor {
  code?: string;
  recoveryCode?: string;
}

/**
 * Marks an authenticator's code as used: it works once, though the app shows it for 30 seconds
 * and Better Auth takes it for longer. The row is the lock; an expired one may be taken again.
 */
const takeAppCode = async (accountId: string, code: string) => {
  const id = hmacSha256(coreKey('account-app-code'), JSON.stringify([accountId, code]), 'hex');
  const row = { value: accountId, expiresAt: new Date(Date.now() + 3 * 60_000) };

  const [taken] = await withSystem('take an authenticator code', (tx) =>
    tx
      .insert(accountVerifications)
      .values({ id, identifier: `app-code-${id}`, ...row })
      .onConflictDoUpdate({
        target: accountVerifications.id,
        set: row,
        setWhere: sql`${accountVerifications.expiresAt} <= ${new Date().toISOString()}`,
      })
      .returning({ id: accountVerifications.id }),
  );

  if (!taken) throw fail('WRONG_CODE', 'That code was used already: wait for the next one');
};

/** `a1b2c-3d4e5`, however the person typed it. */
const recoveryCodeAsMade = (typed: string) => {
  const raw = typed.replace(/[\s-]/g, '').toLowerCase();

  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
};

/** Checks the app's code or a recovery code with Better Auth, for whoever `headers` names. */
const check = async (accountId: string, input: Factor, headers: Headers) => {
  const { api } = auth.get();

  if (!input.code) {
    const code = recoveryCodeAsMade(input.recoveryCode ?? '');

    return api.verifyBackupCode({ body: { code }, headers, returnHeaders: true });
  }

  await takeAppCode(accountId, input.code);

  return api.verifyTOTP({ body: { code: input.code }, headers, returnHeaders: true });
};

const nameOf = (input: Factor) => (input.code ? 'authenticator' : 'recovery code');

const WRONG = new Set(['INVALID_CODE', 'INVALID_BACKUP_CODE']);

/** Runs a check, and logs a wrong code in the person's activity. */
const loggingWrong = async <T>(accountId: string, input: Factor, checked: Promise<T>) => {
  try {
    return await checked;
  } catch (error) {
    if (WRONG.has(refusalOf(error) ?? '')) {
      await recordPersonalEvent(accountId, 'account.sign_in_failed', { method: nameOf(input) });
    }

    throw error;
  }
};

/** The sign-in's second step, for a person's challenge; null for a member's. */
export const finishWithFactor = async (
  context: CoreContext,
  input: InferContractRouterInputs<typeof coreContract>['auth']['signInTwoFactor'],
) => {
  const pending = config.auth.multiOrg ? await pendingSignIn(input.challenge) : null;

  if (!pending) return null;

  const { accountId, headers } = pending;

  return loggingWrong(
    accountId,
    input,
    pending.finish(context, nameOf(input), check(accountId, input, headers)),
  );
};

/** The person at this browser has their phone, or a recovery code. */
export const proveFactor = async (context: CoreContext, input: Factor) => {
  const { accountId } = personOf(context);

  await assertNotLocked(accountId);

  const { headers } = await loggingWrong(
    accountId,
    input,
    answered(check(accountId, input, sessionHeaders(httpOf(context).req))),
  );

  return headers;
};

const requireFactor = async (person: Person, wanted: boolean) => {
  const [row] = await withSystem('read two-factor sign-in', (tx) =>
    tx
      .select({ on: accounts.twoFactorEnabled })
      .from(accounts)
      .where(eq(accounts.id, person.accountId)),
  );

  if (row?.on === wanted) return;

  throw wanted ? fail('NOT_ENABLED', 'Set up two-factor sign-in first') : alreadyOn();
};

const alreadyOn = () => fail('ALREADY_ENABLED', 'Two-factor sign-in is already on');

/** As Better Auth keeps what only the server may read. */
const sealed = async (data: string) =>
  symmetricEncrypt({ key: (await auth.get().$context).secretConfig, data });

/**
 * Starts the setup: a secret for the app, kept as Better Auth keeps its own, which then checks the
 * codes. (Its own `enableTwoFactor` asks for the password, where people here `confirm`.)
 */
export const setUpFactor = async ({ accountId, email }: Person) => {
  // The app gets the bytes of this text, in base32.
  const text = randomToken(24);

  const row = {
    secret: await sealed(text),
    backupCodes: await sealed(JSON.stringify(newRecoveryCodes())),
    failedVerificationCount: 0,
    lockedUntil: null,
  };

  const [started] = await withSystem('start two-factor setup', (tx) =>
    tx
      .insert(accountTwoFactors)
      .values({ id: newId(), accountId, ...row })
      .onConflictDoUpdate({
        target: accountTwoFactors.accountId,
        set: row,
        setWhere: eq(accountTwoFactors.verified, false),
      })
      .returning({ id: accountTwoFactors.id }),
  );

  if (!started) throw alreadyOn();

  const secret = Secret.fromUTF8(text).base32;

  return { secret, uri: otpauthUri(secret, email) };
};

/** The recovery codes not used yet; none while the second step is off. */
const recoveryCodesOf = async (accountId: string) => {
  const { backupCodes } = await auth.get().api.viewBackupCodes({ body: { userId: accountId } });

  return backupCodes;
};

export const countRecoveryCodes = async (accountId: string) =>
  (await recoveryCodesOf(accountId)).length;

/** The app's first code turns the second step on and ends every other session. */
export const turnOnFactor = async (context: CoreContext, code: string) => {
  const person = personOf(context);

  await requireFactor(person, false);

  // Better Auth goes on with a new session here, so that one stays.
  const headers = await proveFactor(context, { code });
  const token = tokenIn(headers);

  const recoveryCodes = await recoveryCodesOf(person.accountId);

  await withSystem('two-factor sign-in is on', async (tx) => {
    await takePlace(tx, person, token);
    await endOtherSessions(tx, person.accountId, { token });
  });
  await recordPersonalEvent(person.accountId, 'account.two_factor_enabled');
  forwardCookies(httpOf(context).res, headers);

  return recoveryCodes;
};

/** Signs the person out everywhere else, for a change `work` makes to their second step. */
const changing = async (person: Person, work: (tx: Transaction) => Promise<unknown>) => {
  await requireFactor(person, true);
  await withSystem('change two-factor sign-in', async (tx) => {
    await work(tx);
    await endOtherSessions(tx, person.accountId, { sessionId: person.sessionId });
  });
};

const ownFactor = ({ accountId }: Person) => eq(accountTwoFactors.accountId, accountId);

export const turnOffFactor = async (person: Person) => {
  await changing(person, async (tx) => {
    await tx.delete(accountTwoFactors).where(ownFactor(person));
    await tx
      .update(accounts)
      .set({ twoFactorEnabled: false })
      .where(eq(accounts.id, person.accountId));
  });
  await recordPersonalEvent(person.accountId, 'account.two_factor_disabled');
};

export const renewRecoveryCodes = async (person: Person) => {
  const codes = newRecoveryCodes();
  const backupCodes = await sealed(JSON.stringify(codes));

  await changing(person, (tx) =>
    tx.update(accountTwoFactors).set({ backupCodes }).where(ownFactor(person)),
  );

  return codes;
};
