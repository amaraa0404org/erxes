import { oc } from '@orpc/contract';
import { z } from 'zod';
import { Id } from './common';
import { COMMON_ERRORS } from './errors';

/** An organisation this session works in, as the member it is there. */
export const Workspace = z.object({
  orgId: Id,
  name: z.string(),
  /** Its logo's address, open to anyone; null when it has none. */
  logoUrl: z.string().nullable(),
  /** The member's role there, by its name. */
  role: z.string(),
  /** They own it. */
  owner: z.boolean(),
  /** The member there (the same person, another member id). */
  userId: Id,
  /** The workspace opens only after signing in with this method: send the browser to `url`. */
  signIn: z.object({ label: z.string(), url: z.string() }).nullable(),
});

const Workspaces = z.object({
  /** The session is a person's own account (CORE_MULTI_ORG): it works in all of these. */
  personal: z.boolean(),
  /** The organisation a request that names none works in. */
  homeOrgId: z.string(),
  organizations: z.array(Workspace),
});

export const workspacesContract = {
  list: oc
    .errors(COMMON_ERRORS)
    .route({
      method: 'GET',
      path: '/workspaces',
      summary: 'List the organisations of this session',
      description:
        "Every organisation the signed-in person is an active member of, by name; a member session's own one otherwise. Send `X-Erxes-Org` with one's id (or `erxesOrg` in the query) to work there as that member",
    })
    .output(Workspaces),
};
