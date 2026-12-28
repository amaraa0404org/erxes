import { type Db, entitlements } from '@erxes/core-db';
import type { WorkspaceStatus } from '@erxes/extension';
import { getTableName, type SQL, sql, type Table } from 'drizzle-orm';
import { serverState } from '~/lib/serverState';
import { WorkspaceClosed } from '~/modules/jobs/jobs';
import { serverHub } from '~/modules/live/hub';
import type { LiveSignal } from '~/modules/live/signals';
import type { EntitlementRow } from './access';

/**
 * The plan of each organisation this process served lately (`entitlementsOf`), until it hears that
 * one was opened or closed. Rows only, so requests may share them.
 */
export const keptPlans = serverState(() => {
  const kept = new Map<string, { row: EntitlementRow | null; at: number }>();

  serverHub().on('signal', (signal: LiveSignal) => {
    if (signal.k === 'standing') kept.delete(signal.o);
  });
  serverHub().on('resync', () => kept.clear());

  return kept;
});

const OPEN = 'active';

/**
 * Whether the organisation is open at this moment, for a statement that reads who is calling:
 * `its` joins `entitlements` to the row that names the organisation.
 */
export const standingNow = (its: SQL) =>
  sql<WorkspaceStatus>`coalesce((select ${entitlements.orgStatus} from ${entitlements} where ${its}), ${OPEN})`;

/** Only rows of open organisations, for a statement that walks over all of them. */
export const openOrg = (rows: Table) =>
  sql<boolean>`not exists (
    select 1 from ${entitlements} standing
    where ${sql.identifier(getTableName(rows))}.org_id = standing.org_id and standing.org_status <> ${OPEN}
  )`;

/**
 * Between two steps of long work, in the organisation's scope: stops it once the organisation is
 * closed (`WorkspaceClosed`).
 */
export const requireOpen = async (tx: Db) => {
  const { rows } = await tx.execute(
    sql`select 1 from ${entitlements} where ${entitlements.orgStatus} <> ${OPEN} limit 1`,
  );

  if (rows.length) throw new WorkspaceClosed();
};

/** What `standingNow` read, as a yes or no. */
export const isOpen = (standing: string) => standing === OPEN;

/**
 * Takes what `standingNow` read. Another process may have closed, deleted or reopened the
 * organisation: then what is kept here no longer holds, and this very request reads it again.
 */
export const heardStanding = (orgId: string, standing: string) => {
  const kept = keptPlans().get(orgId);

  if (kept && (kept.row?.orgStatus ?? OPEN) !== standing) keptPlans().delete(orgId);
};
