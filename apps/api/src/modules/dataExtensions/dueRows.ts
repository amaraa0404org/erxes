import { withSystem } from '@erxes/core-db';
import { type SQL, sql } from 'drizzle-orm';
import { inOrder, partsOf } from '~/lib/sequence';

/** Rows a clean-up is after in one table of an organisation's: `where` tells which, a row being `r`. */
export interface DueRows {
  orgId: string;
  table: SQL;
  where: SQL;
}

/** Tables one statement looks into: Postgres holds a lock on each, and on its indexes, until it ends. */
const TABLES_AT_ONCE = 100;

/**
 * Those of `asked` that have such a row now. One statement asks about many organisations: most
 * have nothing to clean up, and a look into each of a thousand takes longer than a job may.
 */
export const withDueRows = async <T extends DueRows>(reason: string, asked: T[]) => {
  const due: T[] = [];

  await inOrder(partsOf(asked, TABLES_AT_ONCE), async (part) => {
    const looks = part.map(
      ({ table, where }, at) =>
        sql`select ${at}::int as at where exists (select 1 from ${table} r where ${where})`,
    );

    const { rows } = await withSystem(reason, (tx) =>
      tx.execute<{ at: number }>(sql.join(looks, sql` union all `)),
    );

    const found = new Set(rows.map(({ at }) => at));

    due.push(...part.filter((_, at) => found.has(at)));
  });

  return due;
};
