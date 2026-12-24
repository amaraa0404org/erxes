import { oc } from '@orpc/contract';
import { z } from 'zod';
import { Id } from './common';
import { COMMON_ERRORS, ERRORS } from './errors';

const { BILLING_REFUSED, BILLING_UNAVAILABLE } = ERRORS;

const base = oc.errors(COMMON_ERRORS);

/** An organisation this session works in, as the member it is there. */
export const Workspace = z.object({
  orgId: Id,
  name: z.string(),
  /** The member's role there, by its name. */
  role: z.string(),
  /** The member there (the same person, another member id). */
  userId: Id,
  /** The workspace opens only after signing in with this method: send the browser to `url`. */
  signIn: z.object({ label: z.string(), url: z.string() }).nullable(),
});

const Workspaces = z.object({
  /** The session is a person's own account (CORE_MULTI_ORG): it works in all of these. */
  personal: z.boolean(),
  /** Plan & billing answers here (`workspaces.billing`). */
  billingEnabled: z.boolean(),
  /** The organisation a request that names none works in. */
  homeOrgId: z.string(),
  organizations: z.array(Workspace),
});

export const workspacesContract = {
  list: base
    .route({
      method: 'GET',
      path: '/workspaces',
      summary: 'List the organisations of this session',
      description:
        "Every organisation the signed-in person is an active member of, by name; a member session's own one otherwise. Send `X-Erxes-Org` with one's id (or `erxesOrg` in the query) to work there as that member",
    })
    .output(Workspaces),
  billing: base
    .errors({ BILLING_REFUSED, BILLING_UNAVAILABLE })
    .route({
      method: 'POST',
      path: '/workspaces/billing',
      summary: 'Run a billing operation',
      description:
        "Passes one operation to billing for the request's organisation, as its member (owner or not, and the organisation's seats, from core). Answers billing's object. 403 WORKSPACE_UNAVAILABLE when `organizationId` isn't the request's organisation; 400 BILLING_REFUSED with billing's message and status; 503 BILLING_UNAVAILABLE when billing isn't set up or doesn't answer",
    })
    .input(
      z.object({
        organizationId: Id,
        operation: z.string().trim().min(1).max(100),
        input: z.record(z.string(), z.unknown()).default({}),
      }),
    )
    .output(z.record(z.string(), z.unknown())),
};
