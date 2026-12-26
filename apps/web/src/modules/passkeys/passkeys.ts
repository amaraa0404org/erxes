import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { useSetupStatus } from '~/modules/auth/session';

/** Whether this browser takes passkeys here: they belong to one host, and it has to be this one. */
export const usePasskeysWork = () => {
  const { data } = useSetupStatus(true);

  return data?.signIn.passkeys === window.location.hostname && browserSupportsWebAuthn();
};

/** The person closed their device's own window, or let it run out: nothing went wrong. */
export const isCancelled = (error: unknown) =>
  error instanceof Error && ['NotAllowedError', 'AbortError'].includes(error.name);

/** This device made a passkey for the account before. */
export const isMadeAlready = (error: unknown) =>
  error instanceof Error && error.name === 'InvalidStateError';
