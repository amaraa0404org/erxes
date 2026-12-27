import type { ConfirmWay, coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import { accountSessions, withAccount } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { verifyPassword } from '~/lib/crypto';
import type { CoreContext } from '~/orpc';
import { assertWay, confirmFirst, countConfirming } from '../auth/confirmation';
import { accountByEmail } from './accounts';
import { recordPersonalEvent } from './activity';
import { canEmailCodes } from './codeEmail';
import { useAccountCode } from './codes';
import { listPasskeys, passkeyHost } from './passkeyRows';
import { profileOf } from './profile';
import { proveEmail } from './provenEmail';
import { proveFactor } from './secondFactor';
import { type Person, personOf } from './session';
import { assertNotLocked } from './signIn';

const FRESH_MS = 10 * 60_000;

/**
 * The password of an account moved here may be a stranger's, who typed the email of somebody else.
 * So only the code sent to that email confirms, which proves it: until then no second factor, no
 * passkey and no other way in can keep out whoever reads the mailbox.
 */
export const mustProve = ({ emailVerified }: Person) => !emailVerified && canEmailCodes();

/** With a second factor only that proves it is them: a password or a mailbox may be somebody else's by now. */
const typedWaysOf = (profile: { twoFactorEnabled: boolean; hasPassword: boolean }) => {
  if (profile.twoFactorEnabled) return ['app', 'recovery'] satisfies ConfirmWay[];

  return [
    ...(profile.hasPassword && config.auth.signIn.password ? ['password' as const] : []),
    ...(canEmailCodes() ? ['code' as const] : []),
  ];
};

/** What guards the account, and how its person confirms: a passkey is both steps by itself. */
export const protectionOf = async (person: Person) => {
  const [profile, passkeys] = await Promise.all([
    profileOf(person),
    listPasskeys(person.accountId),
  ]);

  const ways: ConfirmWay[] = mustProve(person)
    ? ['code']
    : [...(passkeys.length && passkeyHost() ? ['passkey' as const] : []), ...typedWaysOf(profile)];

  return { profile, passkeys, ways };
};

const isFresh = (at: Date | null) => at !== null && Date.now() - at.getTime() < FRESH_MS;

/**
 * Whether this browser confirmed in the last 10 minutes. Where nothing can be typed to confirm, a
 * sign-in as fresh stands for it: the device with the only passkey may be lost.
 */
export const isConfirmed = (person: Person, ways: ConfirmWay[]) =>
  !mustProve(person) &&
  (isFresh(person.confirmedAt) ||
    (ways.every((way) => way === 'passkey') && isFresh(person.startedAt)));

/** 403 CONFIRM_FIRST unless this browser confirmed in the last 10 minutes. */
export const requireConfirmed = async (person: Person) => {
  if (!isConfirmed(person, (await protectionOf(person)).ways)) throw confirmFirst();
};

/** This browser proved that it is them, just now unless `at` says when. It ends with its session. */
export const keepConfirmed = ({ accountId, sessionId }: Person, at = new Date()) =>
  withAccount(accountId, (tx) =>
    tx.update(accountSessions).set({ confirmedAt: at }).where(eq(accountSessions.id, sessionId)),
  );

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

  assertWay((await protectionOf(person)).ways, way);
  await countConfirming(person.accountId);

  if (way === 'password') await provePassword(person, value);
  else if (way === 'code') {
    await useAccountCode(person.email, value);
    await proveEmail(person);
  } else await proveFactor(context, way === 'app' ? { code: value } : { recoveryCode: value });

  await keepConfirmed(person);
};
