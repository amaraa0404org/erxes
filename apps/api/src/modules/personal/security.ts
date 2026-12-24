import type { coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import { accountLogins, withAccount } from '@erxes/core-db';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { signJwt, verifyJwt } from '~/lib/signing';
import { type CoreContext, httpOf, unscoped } from '~/orpc';
import { loginAt, startAccountSession } from '~/http/accountSession';
import { sessionCookieOptions } from '~/http/cookies';
import { SESSION_COOKIE } from '~/http/readCookies';
import { hashPassword, verifyPassword } from '~/lib/crypto';
import { matchStep, newTotpSecret, otpauthUri } from '../auth/totp';
import { hashCode, lockedOut, newRecoveryCodes } from '../auth/twoFactor.service';
import { openPersonal, sealPersonal } from '../secrets/vault';
import { recordPersonalEvent } from './activity';
import { normalEmail, nextVersion, updateLogin } from './accounts';
import { useAccountCode } from './codes';
import { type Person, personOf } from './session';

type Login = typeof accountLogins.$inferSelect;

type Holder = Pick<Person, 'accountId' | 'version'>;

const options = { typ: 'erxes-account-factor+jwt', audience: 'erxes-account' };
const expired = () => fail('CHALLENGE_EXPIRED', 'Sign in again to continue');
const binding = (accountId: string) => 'authenticator/' + accountId;

/** After a change that ends the person's other sessions, this browser goes on with its own. */
const keepThisBrowser = async (context: CoreContext, person: Person) => {
  const { req, res } = httpOf(context);

  await startAccountSession(req, res, { ...person, version: person.version + 1 });
};

/** The second step a person with an authenticator owes; null for one without. */
export const challengeFor = async (row: Login, method: string | null) => {
  if (row.factor?.lastStep == null) return null;

  return {
    twoFactorRequired: true as const,
    challenge: await signJwt(
      { sv: row.sessionVersion, method },
      { ...options, subject: row.accountId, expiresInSeconds: 300 },
    ),
  };
};

const locked = <T>(
  who: Holder,
  run: (
    row: Login,
    save: (changes: PgUpdateSetSource<typeof accountLogins>) => Promise<unknown>,
  ) => Promise<T>,
) =>
  withAccount(who.accountId, async (tx) => {
    const [row] = await tx
      .select()
      .from(accountLogins)
      .where(eq(accountLogins.sessionVersion, who.version))
      .for('update');

    if (!row) throw expired();

    return run(row, (changes) =>
      tx.update(accountLogins).set(changes).where(eq(accountLogins.accountId, who.accountId)),
    );
  });

/** The authenticator's current code, or an unused recovery code: each works once, 10 tries. */
const useFactor = async (who: Holder, input: { code?: string; recoveryCode?: string }) => {
  const right = await locked(who, async (row, save) => {
    const factor = row.factor;

    if (!factor || factor.lastStep === null) {
      throw fail('NOT_ENABLED', 'Set up two-factor sign-in first');
    }

    if (row.blockedUntil && row.blockedUntil.getTime() > Date.now()) throw lockedOut();

    const step = input.code
      ? matchStep(openPersonal(factor.sealed, binding(row.accountId)), input.code)
      : null;

    const digest = hashCode(input.recoveryCode ?? '');

    if (step !== null && step > factor.lastStep) factor.lastStep = step;
    else if (!input.code && factor.codes.includes(digest))
      factor.codes = factor.codes.filter((code) => code !== digest);
    else {
      const failures = row.failedChecks + 1;
      await save(
        failures >= 10
          ? { failedChecks: 0, blockedUntil: new Date(Date.now() + 900000) }
          : { failedChecks: failures },
      );

      return false;
    }

    await save({ factor, failedChecks: 0, blockedUntil: null });

    return true;
  });

  if (!right) {
    await recordPersonalEvent(who.accountId, 'account.sign_in_failed', {
      method: input.code ? 'authenticator' : 'recovery code',
    });
    throw fail('WRONG_CODE', 'Enter a new code or use an unused recovery code');
  }
};

/** The sign-in's second step, for a person's challenge; null for a member's. */
export const verifyAccountFactor = async (
  input: InferContractRouterInputs<typeof coreContract>['auth']['signInTwoFactor'],
) => {
  if (!config.auth.multiOrg) return null;

  const claims = await verifyJwt(
    input.challenge,
    z.object({ sub: z.string(), sv: z.int(), method: z.string().nullable() }),
    options,
  ).catch(() => null);

  if (!claims) return null;

  await useFactor({ accountId: claims.sub, version: claims.sv }, input);

  const login = await loginAt(claims.sub, claims.sv);

  if (!login) throw expired();

  return { login, method: claims.method };
};

const changeFactor = async (
  context: CoreContext,
  proof: { code?: string; recoveryCode?: string },
  disable: boolean,
) => {
  const who = personOf(context);

  await useFactor(who, proof);

  const codes = newRecoveryCodes();

  await locked(who, async (row, save) => {
    await save({
      ...nextVersion,
      factor: disable || !row.factor ? null : { ...row.factor, codes: codes.map(hashCode) },
    });
  });
  await keepThisBrowser(context, who);

  return { recoveryCodes: codes };
};

/** A new password, proved with the old one or with a code emailed to the person. */
const setPassword = async (
  person: Person,
  input: InferContractRouterInputs<typeof coreContract>['personal']['password'],
) => {
  const login = await loginAt(person.accountId, person.version);

  if (input.code) await useAccountCode(normalEmail(person.email), input.code);
  else if (!(await verifyPassword(input.currentPassword ?? '', login?.passwordHash ?? null))) {
    throw fail('WRONG_PASSWORD', 'The current password is not right');
  }

  if (input.currentPassword === input.newPassword) {
    throw fail('SAME_PASSWORD', 'Choose a password different from the current one');
  }

  await updateLogin(person.accountId, {
    ...nextVersion,
    passwordHash: await hashPassword(input.newPassword),
  });
  await recordPersonalEvent(person.accountId, 'account.password_changed', {
    method: input.code ? 'emailed code' : 'password',
  });
};

const api = unscoped.personal;

export const securityRoutes = {
  password: api.password.handler(async ({ context, input }) => {
    const who = personOf(context);

    await setPassword(who, input);
    await keepThisBrowser(context, who);

    return { ok: true as const };
  }),
  endSessions: api.endSessions.handler(async ({ context }) => {
    const who = personOf(context);
    await locked(who, async (_, save) => save(nextVersion));
    await recordPersonalEvent(who.accountId, 'account.sessions_ended');
    const { req, res } = httpOf(context);
    res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(req), maxAge: undefined });

    return { ok: true as const };
  }),
  twoFactorSetup: api.twoFactorSetup.handler(async ({ context }) => {
    const who = personOf(context);
    const secret = newTotpSecret();
    await locked(who, async (row, save) => {
      if (row.factor?.lastStep != null) throw fail('ALREADY_ENABLED', 'Already enabled');
      await save({
        factor: { sealed: sealPersonal(secret, binding(row.accountId)), lastStep: null, codes: [] },
      });
    });

    return { secret, uri: otpauthUri(secret, who.email) };
  }),
  twoFactorEnable: api.twoFactorEnable.handler(async ({ context, input }) => {
    const who = personOf(context);
    const codes = newRecoveryCodes();
    await locked(who, async (row, save) => {
      const factor = row.factor;

      if (!factor || factor.lastStep !== null) throw fail('NOT_SET_UP', 'Start setup first');
      const step = matchStep(openPersonal(factor.sealed, binding(row.accountId)), input.code);

      if (step === null) throw fail('WRONG_CODE', 'Check your authenticator code');
      await save({
        ...nextVersion,
        factor: { ...factor, lastStep: step, codes: codes.map(hashCode) },
      });
    });
    await keepThisBrowser(context, who);
    await recordPersonalEvent(who.accountId, 'account.two_factor_enabled');

    return { recoveryCodes: codes };
  }),
  twoFactorDisable: api.twoFactorDisable.handler(async ({ context, input }) => {
    await changeFactor(context, input, true);
    await recordPersonalEvent(personOf(context).accountId, 'account.two_factor_disabled');

    return { ok: true as const };
  }),
  twoFactorRecoveryCodes: api.twoFactorRecoveryCodes.handler(({ context, input }) =>
    changeFactor(context, input, false),
  ),
};
