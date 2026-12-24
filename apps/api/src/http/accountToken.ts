import { createPublicKey } from '~/lib/crypto';
import { jwtVerify } from 'jose';
import { z } from 'zod';

export const ACCOUNT_TOKEN = { typ: 'erxes-account+jwt', audience: 'erxes-account' };

export const AccountClaims = z.object({
  sub: z.string().min(1),
  sv: z.int(),
  sid: z.string(),
  auth_time: z.int(),
  method: z.string().nullable(),
  /** The workspaces the person had when it was signed: where to send a call, never a permission. */
  orgs: z.array(z.string()).default([]),
  iat: z.int(),
  exp: z.int(),
});

/** The claims of an account's cookie signed with core's `signingKey` (PEM); undefined for any other. */
export const verifyAccountToken = async (token: string, signingKey: string) => {
  const verified = await jwtVerify(token, createPublicKey(signingKey.replace(/\\n/g, '\n')), {
    algorithms: ['ES256'],
    ...ACCOUNT_TOKEN,
  }).catch(() => null);

  return AccountClaims.safeParse(verified?.payload).data;
};
