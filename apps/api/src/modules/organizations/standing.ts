import { entitlements, organizations, type Transaction } from '@erxes/core-db';
import type { WorkspaceState } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import { fail } from '~/http/errors';

/** Whether a workspace is open and why not. Read it once its row is held: nobody changes it then. */
export const standingOf = async (tx: Transaction, orgId: string) => {
  const [org] = await tx
    .select({
      status: entitlements.orgStatus,
      reason: entitlements.closedReason,
      deletedAt: organizations.deletedAt,
    })
    .from(organizations)
    .leftJoin(entitlements, eq(entitlements.orgId, organizations.id))
    .where(eq(organizations.id, orgId))
    .limit(1);

  const status = org?.status ?? 'active';
  const open: WorkspaceState = status === 'active' ? 'active' : 'closed';

  return {
    status,
    reason: org?.reason ?? null,
    state: org?.deletedAt ? ('deleted' as const) : open,
  };
};

/** Stops a change when somebody else's came first: whoever asked for it saw another state. */
export const assertState = (seen: WorkspaceState | undefined, state: WorkspaceState) => {
  if (seen && seen !== state) {
    throw fail('WORKSPACE_CHANGED', `Somebody changed the workspace before: it is ${state} now`);
  }
};
