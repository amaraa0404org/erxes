import { sql } from 'drizzle-orm';
import { adminDb } from './db';

/** Every row of the database that has `text` somewhere in it, by table; `''` for all rows. */
export const rowsWith = async (text: string) => {
  const { rows: tables } = await adminDb().execute<{ name: string }>(sql`
    select c.oid::regclass::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname ~ '^(public|core_queue)$' order by 1`);

  const found: Record<string, string[]> = {};

  for (const { name } of tables) {
    const { rows } = await adminDb().execute<{ line: string }>(
      sql`select t::text as line from ${sql.raw(name)} t where strpos(t::text, ${text}) > 0 order by 1`,
    );

    if (rows.length) found[name] = rows.map((row) => row.line);
  }

  return found;
};
