import { COUNTRIES, TimeZone } from '@erxes/core-contract';
import type { Db } from '@erxes/core-db';
import { sql } from 'drizzle-orm';

/** Whether Postgres, which reads the zone too (the email ramp's day), has it in its data. */
export const postgresKnowsZone = async (tx: Db, timezone: string) => {
  const { rows } = await tx.execute<{ known: boolean }>(
    sql`select exists (select 1 from pg_timezone_names where name = ${timezone}) as known`,
  );

  return rows[0]?.known === true;
};

/** The zone a new workspace starts in: the browser's when the server knows it, else UTC. */
export const startingZone = async (tx: Db, timezone = 'UTC') =>
  TimeZone.safeParse(timezone).success && (await postgresKnowsZone(tx, timezone))
    ? timezone
    : 'UTC';

declare global {
  namespace Intl {
    interface Locale {
      /** ECMA-402 locale info, not in the TypeScript lib yet: a region's zones. */
      getTimeZones?: () => string[] | undefined;
    }
  }
}

/** A country's zones, by the runtime's locale data; none where it has no such list. */
const zonesOf = (country: string) =>
  new Intl.Locale('und', { region: country }).getTimeZones?.() ?? [];

/** The one country whose clock `timezone` is; none for UTC or a zone countries share. */
export const countryOfZone = (timezone: string) => {
  const [country, another] = COUNTRIES.filter((code) => zonesOf(code).includes(timezone));

  return another ? undefined : country;
};
