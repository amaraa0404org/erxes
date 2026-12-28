import { dataTables, withOrg, withSystem } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { inOrder } from '~/lib/sequence';
import { tableIn } from './definitions';
import { withDueRows } from './dueRows';
import { historyRemoval } from './valueHistory';

/** How long a custom record stays in the recycle bin. */
const KEPT_DAYS = 30;

const REASON = 'cleanup: custom records recycle bin';

/**
 * Housekeeping: custom records in the recycle bin 30 days are deleted for good, every
 * organisation's. Their links go with them (the tables' foreign keys), and their value history.
 * Each table commits on its own, so the job holds one organisation's locks at a time: one
 * transaction over all of them would fill Postgres's lock table and fail other organisations'
 * requests.
 */
export const purgeDeletedRecords = async () => {
  const tables = await withSystem(REASON, (tx) =>
    tx
      .select({
        orgId: dataTables.orgId,
        recordType: dataTables.recordType,
        tableName: dataTables.tableName,
      })
      .from(dataTables)
      .where(eq(dataTables.kind, 'object')),
  );

  const due = await withDueRows(
    REASON,
    tables.map(({ orgId, recordType, tableName }) => ({
      orgId,
      recordType,
      table: tableIn(orgId, tableName),
      where: sql`r.deleted_at < now() - make_interval(days => ${KEPT_DAYS})`,
    })),
  );

  let removed = 0;

  await inOrder(due, async ({ orgId, recordType, table, where }) => {
    const { rows } = await withOrg(orgId, (tx) =>
      tx.execute<{ removed: number }>(
        sql`with gone as (delete from ${table} r where ${where} returning r.id),
            history as (${historyRemoval(recordType, sql`select id from gone`)})
          select count(*)::int as removed from gone`,
      ),
    );

    removed += rows[0]?.removed ?? 0;
  });

  return removed;
};
