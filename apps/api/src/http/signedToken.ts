import { jwtVerify } from 'jose';
import type { z } from 'zod';
import { createPublicKey } from '~/lib/crypto';

const verifiedWith = async (
  signingKey: string,
  token: string,
  expected: { typ: string; audience: string },
) => {
  const verified = await jwtVerify(token, createPublicKey(signingKey), {
    algorithms: ['ES256'],
    ...expected,
  }).catch(() => null);

  return verified?.payload;
};

/**
 * The claims of a token signed with one of core's `signingKeys` (PEM); undefined for any other.
 * Core itself reads its tokens with `verifyJwt`: this needs none of core's settings, for the
 * Worker's route.
 */
export const readSigned = async <T>(
  token: string,
  signingKeys: string[],
  expected: { typ: string; audience: string },
  claims: z.ZodType<T>,
) => {
  const payloads = await Promise.all(signingKeys.map((key) => verifiedWith(key, token, expected)));

  return claims.safeParse(payloads.find(Boolean)).data;
};
