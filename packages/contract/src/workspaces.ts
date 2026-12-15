import { oc } from '@orpc/contract';
import { z } from 'zod';
import { Id } from './common';
import { COMMON_ERRORS, ERRORS } from './errors';

const {
  ALREADY_LINKED,
  BILLING_REFUSED,
  BILLING_UNAVAILABLE,
  HOME_SESSION_REQUIRED,
  INVALID_CREDENTIALS,
  NOT_ENABLED,
  ORGANIZATION_REQUIRED,
  SIGN_IN_UNAVAILABLE,
  TOO_MANY_ATTEMPTS,
  TWO_FACTOR_REQUIRED,
  WRONG_CODE,
  WRONG_PASSWORD,
} = ERRORS;

const base = oc.errors({ ...COMMON_ERRORS, HOME_SESSION_REQUIRED, NOT_ENABLED });

/** An organisation this session works in, as the member it is there. */
const Workspace = z.object({
  orgId: z.string(),
  name: z.string(),
  /** The member's role there, by its name. */
  role: z.string(),
  /** The member there (the same person, another member id). */
  userId: z.string(),
});

const Workspaces = z.object({
  /** CORE_MULTI_ORG: linked organisations work in this session. */
  enabled: z.boolean(),
  /** Plan & billing answers here (`workspaces.billing`). */
  billingEnabled: z.boolean(),
  /** The organisation the session cookie signed in to. */
  homeOrgId: z.string(),
  /** The home organisation first, then the linked ones by name. */
  organizations: z.array(Workspace),
});

export const workspacesContract = {
  list: base
    .route({
      method: 'GET',
      path: '/workspaces',
      summary: 'List the organisations of this session',
      description:
        "The session's own organisation and the organisations linked to it whose member is active and whose link holds. Send `X-Erxes-Org` with one's id (or `erxesOrg` in the query) to work there as that member",
    })
    .output(Workspaces),
  link: base
    .errors({
      ALREADY_LINKED,
      INVALID_CREDENTIALS,
      ORGANIZATION_REQUIRED,
      SIGN_IN_UNAVAILABLE,
      TOO_MANY_ATTEMPTS,
      TWO_FACTOR_REQUIRED,
      WRONG_CODE,
      WRONG_PASSWORD,
    })
    .route({
      method: 'POST',
      path: '/workspaces/link',
      summary: 'Link another organisation',
      description:
        "Proves control of both members: the current password of the session's member and the other member's email and password, with its authenticator `code` when it has two-factor sign-in. From the session's own organisation only. 400 WRONG_PASSWORD for the current password; 401 INVALID_CREDENTIALS for the other member's; 400 ORGANIZATION_REQUIRED when the email is in several organisations; 400 TWO_FACTOR_REQUIRED or WRONG_CODE for the code; 400 SIGN_IN_UNAVAILABLE for a member who signs in through a directory; 409 ALREADY_LINKED when the other member is linked to someone else; 409 NOT_ENABLED without CORE_MULTI_ORG; 403 HOME_SESSION_REQUIRED from a linked organisation or an API key",
    })
    .input(
      z.object({
        email: z.string().trim().check(z.email()).max(254),
        password: z.string().min(1).max(256),
        currentPassword: z.string().min(1).max(256),
        organizationId: Id.optional(),
        /** The other member's authenticator code, when they have two-factor sign-in. */
        code: z
          .string()
          .trim()
          .regex(/^\d{6}$/)
          .optional(),
      }),
    )
    .output(Workspaces),
  unlink: base
    .route({
      method: 'POST',
      path: '/workspaces/unlink',
      summary: 'Unlink an organisation',
      description:
        "Ends the link to one organisation: this session no longer works there. From the session's own organisation only. 404 NOT_FOUND when it isn't linked; 409 NOT_ENABLED without CORE_MULTI_ORG; 403 HOME_SESSION_REQUIRED from a linked organisation or an API key",
    })
    .input(z.object({ organizationId: Id }))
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
