import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import { useQuery } from '@tanstack/react-query';
import { useSetupStatus } from '~/modules/auth/session';

/** Whether this browser takes passkeys here: they belong to one host, and it has to be this one. */
export const usePasskeysWork = () => {
  const { data } = useSetupStatus(true);

  return data?.signIn.passkeys === window.location.hostname && browserSupportsWebAuthn();
};

/** A browser that can't say keeps the common case. */
const askOnlySecurityKeys = async () => {
  if (!('getClientCapabilities' in PublicKeyCredential)) return false;

  const can = await PublicKeyCredential.getClientCapabilities();

  return can.passkeyPlatformAuthenticator === false && can.hybridTransport === false;
};

/**
 * Whether this browser neither keeps passkeys nor asks a phone for one, as Firefox on Linux: there
 * they are only on a security key, so that is what a button names.
 */
export const useOnlySecurityKeys = () => {
  const { data } = useQuery({
    queryKey: ['only-security-keys'],
    queryFn: askOnlySecurityKeys,
    staleTime: Infinity,
    retry: false,
  });

  return data ?? false;
};

/** The person closed their device's own window, or let it run out: nothing went wrong. */
export const isCancelled = (error: unknown) =>
  error instanceof Error && ['NotAllowedError', 'AbortError'].includes(error.name);

/** This device made a passkey for the account before. */
export const isMadeAlready = (error: unknown) =>
  error instanceof Error && error.name === 'InvalidStateError';
