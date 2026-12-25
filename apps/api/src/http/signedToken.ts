import { jwtVerify } from 'jose';
import type { z } from 'zod';
import { createPublicKey } from '~/lib/crypto';

/**
 * The claims of a token signed with core's `signingKey` (PEM); undefined for any other. Core itself
 * reads its tokens with `verifyJwt`: this needs none of core's settings, for the Worker's route.
 */
export const readSigned = async <T>(
  token: string,
  signingKey: string,
  expected: { typ: string; audience: string },
  claims: z.ZodType<T>,
) => {
  const verified = await jwtVerify(token, createPublicKey(signingKey.replace(/\\n/g, '\n')), {
    algorithms: ['ES256'],
    ...expected,
  }).catch(() => null);

  return claims.safeParse(verified?.payload).data;
};
