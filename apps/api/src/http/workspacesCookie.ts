import { z } from 'zod';
import { readSigned } from './signedToken';

/**
 * The person at this browser and the workspaces they have, next to their session's cookie: only
 * to send a call to the core that serves its workspace (`worker/route.ts`). It signs nobody in.
 */
export const WORKSPACES_COOKIE = 'erxes_workspaces';

export const WORKSPACES_TOKEN = { typ: 'erxes-workspaces+jwt', audience: 'erxes-route' };

const WorkspacesClaims = z.object({ sub: z.string().min(1), orgs: z.array(z.string()) });

/** The claims of that cookie signed with one of core's keys (PEM); undefined for any other. */
export const verifyWorkspacesToken = (token: string, signingKeys: string[]) =>
  readSigned(token, signingKeys, WORKSPACES_TOKEN, WorkspacesClaims);
