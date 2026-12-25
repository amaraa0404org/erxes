import { createPublicKey } from '~/lib/crypto';
import { jwtVerify } from 'jose';
import { z } from 'zod';

/**
 * The person at this browser and the workspaces they have, next to their session's cookie: only
 * to send a call to the core that serves its workspace (`worker/route.ts`). It signs nobody in.
 */
export const WORKSPACES_COOKIE = 'erxes_workspaces';

export const WORKSPACES_TOKEN = { typ: 'erxes-workspaces+jwt', audience: 'erxes-route' };

const WorkspacesClaims = z.object({ sub: z.string().min(1), orgs: z.array(z.string()) });

/** The claims of that cookie signed with core's `signingKey` (PEM); undefined for any other. */
export const verifyWorkspacesToken = async (token: string, signingKey: string) => {
  const verified = await jwtVerify(token, createPublicKey(signingKey.replace(/\\n/g, '\n')), {
    algorithms: ['ES256'],
    ...WORKSPACES_TOKEN,
  }).catch(() => null);

  return WorkspacesClaims.safeParse(verified?.payload).data;
};
