import { entitlements, perHost } from '@erxes/core-db';
import { type SQL, sql } from 'drizzle-orm';
import type { EntitlementRow } from './access';

/** The plan of each organisation this process served lately (`entitlementsOf`). */
export const keptPlans = perHost(
  () => new Map<string, { row: EntitlementRow | null; at: number }>(),
);

const OPEN = 'active';

/**
 * Whether the organisation is open at this moment, for a statement that reads who is calling:
 * `its` joins `entitlements` to the row that names the organisation.
 */
export const standingNow = (its: SQL) =>
  sql<string>`coalesce((select ${entitlements.orgStatus} from ${entitlements} where ${its}), ${OPEN})`;

/** What `standingNow` read, as a yes or no. */
export const isOpen = (standing: string) => standing === OPEN;

/**
 * Takes what `standingNow` read. Another process may have closed, deleted or reopened the
 * organisation: then what is kept here no longer holds, and this very request reads it again.
 */
export const heardStanding = (orgId: string, standing: string) => {
  const kept = keptPlans.get().get(orgId);

  if (kept && (kept.row?.orgStatus ?? OPEN) !== standing) keptPlans.get().delete(orgId);
};
