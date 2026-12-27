import { config } from '~/config';
import { deriveKey, hmacSha256, safeEqual } from './crypto';

export const coreKey = (info: string) => deriveKey(config.auth.encryptionKey, info);

/** `CORE_JWT_SECRET` and the ones before it: what any of them signed is good until it ends. */
export const jwtSecrets = () => [config.auth.jwtSecret, ...config.auth.retiredJwtSecrets];

/**
 * Signs what outlives a change of `CORE_ENCRYPTION_KEY`: addresses in emails already sent, and
 * those other services call. A signature made with a retired key stays good; new ones use today's.
 */
export const coreSigner = (info: string) => {
  const signWith = (secret: string, value: string) =>
    hmacSha256(deriveKey(secret, info), value, 'base64url');

  /** What each key signs it as, today's first. */
  const signatures = (value: string) =>
    [config.auth.encryptionKey, ...config.auth.retiredEncryptionKeys].map((secret) =>
      signWith(secret, value),
    );

  return {
    sign: (value: string) => signWith(config.auth.encryptionKey, value),
    signatures,
    isSigned: (value: string, signature: string) =>
      signatures(value).some((made) => safeEqual(signature, made)),
  };
};
