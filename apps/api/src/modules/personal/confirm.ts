import type { ConfirmWay, coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { verifyPassword } from '~/lib/crypto';
import type { CoreContext } from '~/orpc';
import {
  assertWay,
  confirmFirst,
  countConfirming,
  hasConfirmed,
  keepConfirmed,
} from '../auth/confirmation';
import { accountByEmail } from './accounts';
import { recordPersonalEvent } from './activity';
import { canEmailCodes } from './codeEmail';
import { useAccountCode } from './codes';
import { profileOf } from './profile';
import { proveFactor } from './secondFactor';
import { type Person, personOf } from './session';
import { assertNotLocked } from './signIn';

/** Where nothing can be typed to confirm, a sign-in as fresh as a confirmation stands for one. */
const FRESH_MS = 10 * 60_000;

/** With a second factor only that proves it is them: a password or a mailbox may be somebody else's by now. */
export const waysOf = (profile: { twoFactorEnabled: boolean; hasPassword: boolean }) => {
  if (profile.twoFactorEnabled) return ['app', 'recovery'] satisfies ConfirmWay[];

  return [
    ...(profile.hasPassword && config.auth.signIn.password ? ['password' as const] : []),
    ...(canEmailCodes() ? ['code' as const] : []),
  ];
};

export const isConfirmed = async (person: Person, ways: ConfirmWay[]) =>
  ways.length ? hasConfirmed(person.sessionId) : Date.now() - person.startedAt.getTime() < FRESH_MS;

/** 403 CONFIRM_FIRST unless this browser confirmed in the last 10 minutes. */
export const requireConfirmed = async (person: Person) => {
  if (!(await isConfirmed(person, waysOf(await profileOf(person))))) throw confirmFirst();
};

const provePassword = async ({ accountId, email }: Person, typed: string) => {
  await assertNotLocked(accountId);

  const account = await accountByEmail(email);

  if (await verifyPassword(typed, account?.passwordHash ?? null)) return;

  await recordPersonalEvent(accountId, 'account.sign_in_failed', { method: 'password' });

  throw fail('WRONG_PASSWORD', 'The password is not right');
};

export const confirmPerson = async (
  context: CoreContext,
  { way, value }: InferContractRouterInputs<typeof coreContract>['personal']['confirm'],
) => {
  const person = personOf(context);

  assertWay(waysOf(await profileOf(person)), way);
  await countConfirming(person.accountId);

  if (way === 'password') await provePassword(person, value);
  else if (way === 'code') await useAccountCode(person.email, value);
  else await proveFactor(context, way === 'app' ? { code: value } : { recoveryCode: value });

  await keepConfirmed(person.sessionId);
};
