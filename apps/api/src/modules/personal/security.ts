import type { coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import { accountLogins, withAccount } from '@erxes/core-db';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { signJwt, verifyJwt } from '~/lib/signing';
import { type CoreContext, httpOf, unscoped } from '~/orpc';
import { SESSION_COOKIE, sessionCookieOptions } from '~/http/cookies';
import { matchStep, newTotpSecret, otpauthUri } from '../auth/totp';
import { hashCode, lockedOut, newRecoveryCodes } from '../auth/twoFactor.service';
import { openPersonal, sealPersonal } from '../secrets/vault';
import { recordPersonalEvent } from './activity';
import { proveLogin } from './login';
import { issueAccount, personOf } from './session';

type Login = typeof accountLogins.$inferSelect;

type Person = { accountId: string; version: number };

const options = { typ: 'erxes-account-factor+jwt', audience: 'erxes-account' };
const expired = () => fail('CHALLENGE_EXPIRED', 'Sign in again to continue');
const binding = (accountId: string) => 'authenticator/' + accountId;
const fresh = { sessionVersion: sql`${accountLogins.sessionVersion}+1`, updatedAt: sql`now()` };

const independent = (context: CoreContext) => {
  const who = personOf(context);

  if (who.home) throw fail('NOT_ALLOWED', 'Use your existing sign-in settings');

  return who;
};

export const challengeFor = async (row: Login) => {
  if (row.factor?.lastStep == null) return null;

  return {
    twoFactorRequired: true as const,
    challenge: await signJwt(
      { sv: row.sessionVersion },
      { ...options, subject: row.accountId, expiresInSeconds: 300 },
    ),
  };
};

const locked = <T>(
  who: Person,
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

export const verifyAccountFactor = async (
  input: InferContractRouterInputs<typeof coreContract>['auth']['signInTwoFactor'],
) => {
  if (!config.auth.multiOrg) return null;

  const claims = await verifyJwt(
    input.challenge,
    z.object({ sub: z.string(), sv: z.int() }),
    options,
  ).catch(() => null);

  if (!claims) return null;
  const who = { accountId: claims.sub, version: claims.sv };

  const verified = await locked(who, async (row, save) => {
    const factor = row.factor;

    if (!factor || factor.lastStep === null) throw expired();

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

  if (!verified) {
    await recordPersonalEvent(who.accountId, 'account.sign_in_failed', {
      method: input.code ? 'authenticator' : 'recovery code',
    });
    throw fail('WRONG_CODE', 'Enter a new code or use an unused recovery code');
  }

  return who;
};

const change = async (context: CoreContext, password: string, disable: boolean) => {
  const who = independent(context);
  await proveLogin(who, password);
  const codes = newRecoveryCodes();
  await locked(who, async (row, save) => {
    if (!row.factor || row.factor.lastStep === null)
      throw fail('NOT_ENABLED', 'Set up two-factor sign-in first');
    await save({
      ...fresh,
      factor: disable ? null : { ...row.factor, codes: codes.map(hashCode) },
    });
  });
  await issueAccount(context, who.accountId, who.version + 1);

  return { recoveryCodes: codes };
};

const api = unscoped.personal;

export const securityRoutes = {
  endSessions: api.endSessions.handler(async ({ context }) => {
    const who = independent(context);
    await locked(who, async (_, save) => save(fresh));
    await recordPersonalEvent(who.accountId, 'account.sessions_ended');
    const { req, res } = httpOf(context);
    res.clearCookie(SESSION_COOKIE, { ...sessionCookieOptions(req), maxAge: undefined });

    return { ok: true as const };
  }),
  twoFactorSetup: api.twoFactorSetup.handler(async ({ context }) => {
    const who = independent(context);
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
    const who = independent(context);
    const codes = newRecoveryCodes();
    await locked(who, async (row, save) => {
      const factor = row.factor;

      if (!factor || factor.lastStep !== null) throw fail('NOT_SET_UP', 'Start setup first');
      const step = matchStep(openPersonal(factor.sealed, binding(row.accountId)), input.code);

      if (step === null) throw fail('WRONG_CODE', 'Check your authenticator code');
      await save({ ...fresh, factor: { ...factor, lastStep: step, codes: codes.map(hashCode) } });
    });
    await issueAccount(context, who.accountId, who.version + 1);
    await recordPersonalEvent(who.accountId, 'account.two_factor_enabled');

    return { recoveryCodes: codes };
  }),
  twoFactorDisable: api.twoFactorDisable.handler(async ({ context, input }) => {
    await change(context, input.password, true);
    await recordPersonalEvent(personOf(context).accountId, 'account.two_factor_disabled');

    return { ok: true as const };
  }),
  twoFactorRecoveryCodes: api.twoFactorRecoveryCodes.handler(({ context, input }) =>
    change(context, input.password, false),
  ),
};
