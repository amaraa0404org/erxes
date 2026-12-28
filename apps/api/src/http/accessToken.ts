import { jwtVerify } from 'jose';
import { z } from 'zod';

export const AUDIENCE = 'erxes-core';

const AccessClaims = z.object({
  typ: z.literal('core_access'),
  sub: z.string().min(1),
  org: z.string().min(1),
  /** The member's session version when it was issued (see `users.sessionVersion`). */
  sv: z.number(),
  sid: z.string().optional(),
  iat: z.number(),
  exp: z.number(),
  /** When the member signed in; tokens from before renewal existed have only `iat`. */
  auth_time: z.number().optional(),
});

export type AccessClaims = z.infer<typeof AccessClaims>;

const verifiedWith = async (secret: string, token: string) => {
  const verified = await jwtVerify(token, new TextEncoder().encode(secret), {
    algorithms: ['HS256'],
    audience: AUDIENCE,
  }).catch(() => null);

  return verified?.payload;
};

/** The claims of a member token signed with one of `secrets`; undefined for any other. */
export const verifyAccessToken = async (token: string, secrets: string[]) => {
  const payloads = await Promise.all(secrets.map((secret) => verifiedWith(secret, token)));

  return AccessClaims.safeParse(payloads.find(Boolean)).data;
};
