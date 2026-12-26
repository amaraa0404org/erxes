import { APIError } from 'better-auth/api';
import { fail } from '~/http/errors';
import { invalidCredentials } from '../auth/signInAccounts';
import { lockedOut } from '../auth/twoFactor.service';

export const wrongEmailedCode = () =>
  fail('WRONG_CODE', "That code doesn't match or has expired: check it or ask for another");

const wrongFactor = () => fail('WRONG_CODE', 'Enter a new code or use an unused recovery code');

const signInAgain = () => fail('CHALLENGE_EXPIRED', 'Sign in again to continue');

/** The question to the person's device is over, or was answered already. */
export const questionOver = () => fail('CHALLENGE_EXPIRED', 'That took too long: try again');

export const wrongPasskey = () => fail('WRONG_PASSKEY', "That passkey doesn't work here");

const wrongPassword = () => fail('WRONG_PASSWORD', 'The current password is not right');

/** What each of Better Auth's refusals is in core's contract. */
const ANSWERS = new Map<string, () => Error>([
  ['INVALID_OTP', wrongEmailedCode],
  ['OTP_EXPIRED', wrongEmailedCode],
  ['TOO_MANY_ATTEMPTS', wrongEmailedCode],
  ['INVALID_EMAIL_OR_PASSWORD', invalidCredentials],
  ['EMAIL_NOT_VERIFIED', invalidCredentials],
  ['INVALID_PASSWORD', wrongPassword],
  ['PASSWORD_TOO_LONG', wrongPassword],
  ['INVALID_CODE', wrongFactor],
  ['INVALID_BACKUP_CODE', wrongFactor],
  ['INVALID_TWO_FACTOR_COOKIE', signInAgain],
  ['TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE', signInAgain],
  ['ACCOUNT_TEMPORARILY_LOCKED', lockedOut],
  ['TOTP_ALREADY_ENABLED', () => fail('ALREADY_ENABLED', 'Two-factor sign-in is already on')],
  ['TOTP_NOT_ENABLED', () => fail('NOT_SET_UP', 'Start the setup first')],
  ['BACKUP_CODES_NOT_ENABLED', () => fail('NOT_ENABLED', 'Set up two-factor sign-in first')],
  ['CHALLENGE_NOT_FOUND', questionOver],
  ['PASSKEY_NOT_FOUND', wrongPasskey],
  ['AUTHENTICATION_FAILED', wrongPasskey],
  ['FAILED_TO_VERIFY_REGISTRATION', wrongPasskey],
  ['UNAUTHORIZED', () => fail('UNAUTHORIZED', 'Sign in to continue')],
]);

/** The code Better Auth refused with; undefined for any other error. */
export const refusalOf = (error: unknown): string | undefined => {
  if (error instanceof APIError) return error.body?.code;

  return error instanceof Error && error.cause ? refusalOf(error.cause) : undefined;
};

/** Better Auth's answer, or its refusal as one of the contract's errors. */
export const answered = async <T>(asked: Promise<T>) => {
  try {
    return await asked;
  } catch (error) {
    const answer = error instanceof APIError && ANSWERS.get(refusalOf(error) ?? '')?.();

    if (!answer) throw error;

    answer.cause = error;

    throw answer;
  }
};
