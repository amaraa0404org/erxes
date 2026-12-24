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

/** The claims of a member token signed with `secret`; undefined for any other. */
export const verifyAccessToken = async (token: string, secret: string) => {
  const verified = await jwtVerify(token, new TextEncoder().encode(secret), {
    algorithms: ['HS256'],
    audience: AUDIENCE,
  }).catch(() => null);

  return AccessClaims.safeParse(verified?.payload).data;
};
