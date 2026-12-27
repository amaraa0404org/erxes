import { z } from 'zod';
import { base } from './authBase';
import { Id, isoDate } from './common';
import { ERRORS } from './errors';
import { Workspace } from './workspaces';

const route = base.errors({
  CONFIRM_FIRST: ERRORS.CONFIRM_FIRST,
  RESTORE_TOO_LATE: ERRORS.RESTORE_TOO_LATE,
});

const ok = z.object({ ok: z.literal(true) });

/** A deleted workspace, as one of its members knows it. */
export const DeletedWorkspace = z.object({
  orgId: Id,
  name: z.string(),
  logoUrl: z.string().nullable(),
  /** For its owners; null for its other members. */
  owned: z
    .object({
      /** The zone its days are in. */
      timezone: z.string(),
      deletedAt: isoDate(),
      /** When it is gone for good. */
      purgeAt: isoDate(),
      /** The owner who deleted it, by name; null when whoever runs the server did. */
      deletedBy: z.string().nullable(),
      /** An owner deleted it: any of them restores it. */
      restorable: z.boolean(),
      /** Why the server deleted it, if it said. */
      reason: z.string().nullable(),
      /** It is restored only after signing in with this method, as it opens. */
      signIn: Workspace.shape.signIn,
    })
    .nullable(),
});

export type DeletedWorkspace = z.infer<typeof DeletedWorkspace>;

const Deletion = z.object({
  orgId: Id,
  name: z.string(),
  logoUrl: z.string().nullable(),
  timezone: z.string(),
  /** Whether it is open to work in: a closed one's team page isn't reached. */
  open: z.boolean(),
  /** Nobody else owns it. */
  onlyOwner: z.boolean(),
  /** Nobody else works in it. */
  alone: z.boolean(),
  /** The day it would be gone for good, were it deleted now. */
  purgeAt: isoDate(),
  people: z.int(),
  contacts: z.object({
    count: z.int(),
    /** There are more: counting stopped here. */
    capped: z.boolean(),
  }),
  files: z.object({ count: z.int(), bytes: z.int() }),
  plugins: z.int(),
});

export type Deletion = z.infer<typeof Deletion>;

const byWorkspace = z.object({ organizationId: Id });

/** An owner deletes their workspace, and restores it until its last day. */
export const personalWorkspaceRoutes = {
  deletion: route
    .route({
      method: 'GET',
      path: '/personal/workspace/deletion',
      summary: 'Get what deleting a workspace takes with it',
      description: 'For its owners: 404 for anybody else',
    })
    .input(byWorkspace)
    .output(Deletion),
  deleteWorkspace: route
    .route({
      method: 'POST',
      path: '/personal/workspace/delete',
      summary: 'Delete a workspace',
      description:
        "For its owners, where people make workspaces themselves (409 NOT_ENABLED elsewhere): nobody gets in from now on, and it is removed for good when the restore window ends (`purgeAt`, 30 days unless the server's rules say otherwise). `name` is its name, typed. 403 CONFIRM_FIRST when this browser has not confirmed in the last 10 minutes. One another owner deleted already stays as it is",
    })
    .input(byWorkspace.extend({ name: z.string().max(200) }))
    .output(ok),
  restoreWorkspace: route
    .route({
      method: 'POST',
      path: '/personal/workspace/restore',
      summary: 'Restore a deleted workspace',
      description:
        'For its owners, as it was before. 400 LIMIT_EXCEEDED when they own `workspaceLimit` others already; 403 NOT_ALLOWED when the server deleted it; 409 RESTORE_TOO_LATE after its last day',
    })
    .input(byWorkspace)
    .output(ok),
};
