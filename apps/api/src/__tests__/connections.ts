import { sql } from 'drizzle-orm';
import { adminDb } from './db';

/** How many connections of this name Postgres has: what a part of core calls its own. */
export const connections = async (name: string) => {
  const { rows } = await adminDb().execute<{ count: number }>(sql`
    select count(*)::int as count from pg_stat_activity
    where datname = current_database() and application_name = ${name}
  `);

  return rows[0]?.count;
};
