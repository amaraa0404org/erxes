import type { coreContract } from '@erxes/core-contract';
import { accounts, accountTwoFactors, accountVerifications, withSystem } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { eq, sql } from 'drizzle-orm';
import { symmetricEncrypt } from 'better-auth/crypto';
import { config } from '~/config';
import { forwardCookies, sessionHeaders } from '~/http/accountSession';
import { fail } from '~/http/errors';
import { coreKey } from '~/lib/coreKey';
import { hmacSha256 } from '~/lib/crypto';
import { type CoreContext, httpOf } from '~/orpc';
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

/** The person at this browser has their phone, or a recovery code: before the factor changes. */
const proveFactor = async (context: CoreContext, input: Factor) => {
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

  throw wanted
    ? fail('NOT_ENABLED', 'Set up two-factor sign-in first')
    : fail('ALREADY_ENABLED', 'Two-factor sign-in is already on');
};

/** Starts the setup: the secret for the app. 400 WRONG_PASSWORD when they have one and it isn't it. */
export const setUpFactor = async (context: CoreContext, password: string | undefined) => {
  await requireFactor(personOf(context), false);

  const started = await answered(
    auth.get().api.enableTwoFactor({
      body: { method: 'totp', password },
      headers: sessionHeaders(httpOf(context).req),
    }),
  );

  const uri = 'totpURI' in started ? started.totpURI : '';

  return { uri, secret: new URL(uri).searchParams.get('secret') ?? '' };
};

/** The app's first code turns the second step on and ends every other session. */
export const turnOnFactor = async (context: CoreContext, code: string) => {
  const person = personOf(context);

  await requireFactor(person, false);

  // Better Auth goes on with a new session here, so that one stays.
  const headers = await proveFactor(context, { code });
  const token = tokenIn(headers);

  const { backupCodes } = await auth
    .get()
    .api.viewBackupCodes({ body: { userId: person.accountId } });

  await withSystem('two-factor sign-in is on', async (tx) => {
    await takePlace(tx, person, token);
    await endOtherSessions(tx, person.accountId, { token });
  });
  await recordPersonalEvent(person.accountId, 'account.two_factor_enabled');
  forwardCookies(httpOf(context).res, headers);

  return backupCodes;
};

/** Turns the second step off, or replaces the recovery codes, once the person proved they have it. */
export const changeFactor = async (context: CoreContext, input: Factor, disable: boolean) => {
  const person = personOf(context);

  await requireFactor(person, true);
  await proveFactor(context, input);

  const codes = newRecoveryCodes();
  const { secretConfig } = await auth.get().$context;
  const backupCodes = await symmetricEncrypt({ key: secretConfig, data: JSON.stringify(codes) });

  await withSystem('change two-factor sign-in', async (tx) => {
    const own = eq(accountTwoFactors.accountId, person.accountId);

    if (disable) {
      await tx.delete(accountTwoFactors).where(own);
      await tx
        .update(accounts)
        .set({ twoFactorEnabled: false })
        .where(eq(accounts.id, person.accountId));
    } else await tx.update(accountTwoFactors).set({ backupCodes }).where(own);

    await endOtherSessions(tx, person.accountId, { sessionId: person.sessionId });
  });

  return codes;
};
