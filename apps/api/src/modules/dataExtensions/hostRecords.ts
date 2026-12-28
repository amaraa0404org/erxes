import {
  companies,
  customers,
  type Db,
  dataFields,
  dataTables,
  products,
  trash,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { textArray } from '@erxes/plugin-sdk/filter';
import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { inOrder } from '~/lib/sequence';
import { assertRecordRight, findRecordType } from '~/modules/recordTypes/recordTypes.service';
import { columnsOf, holdsLink, linkColumn, pluginOf } from './columns';
import { type DataFieldRow, fieldsOf, qualified, tableIn, tableOf } from './definitions';
import { type DueRows, withDueRows } from './dueRows';

/**
 * Values and links once a record is gone: core's merged records hand theirs to the one kept,
 * core's records deleted for good (out of the recycle bin) are swept up hourly, and a plugin
 * says when its records are gone, so the links core keeps to them go. Links a plugin's
 * records hold are the plugin's to change.
 */

/** Relation fields, of any record type, that link to these record types' records. */
const linksTo = (client: Db, recordTypes: string[]) =>
  client
    .select()
    .from(dataFields)
    .where(
      and(
        eq(dataFields.type, 'relation'),
        inArray(sql`${dataFields.relation} ->> 'targetRecordType'`, recordTypes),
      ),
    );

/** A pairs table's column of the linked records, and the one of the linking side. */
const pairColumns = (side: 'source' | 'inverse') =>
  side === 'source'
    ? { theirs: sql`target_id`, mine: sql`source_id` }
    : { theirs: sql`source_id`, mine: sql`target_id` };

type LinkPlace = { pairs: string; columns: ReturnType<typeof pairColumns> } | { column: SQL };

/**
 * Where core keeps a relation field's links: a many-to-many's pairs in their own table, others in
 * a column of the field's record type. Null when the other side holds them.
 */
const linkOf = ({ relation, column, recordType }: DataFieldRow): LinkPlace | null => {
  if (relation?.pairsTable)
    return { pairs: relation.pairsTable, columns: pairColumns(relation.side) };

  return relation && column && holdsLink(recordType, relation) && !pluginOf(recordType)
    ? { column: sql`${sql.identifier(linkColumn(column))}` }
    : null;
};

/**
 * Runs `pairs` for each many-to-many to `recordType`, and `column` for each link column that
 * holds its records' ids.
 */
const eachLink = async (
  client: Db,
  recordType: string,
  pairs: (table: SQL, columns: ReturnType<typeof pairColumns>) => Promise<unknown>,
  column: (table: SQL, link: SQL) => Promise<unknown>,
) => {
  await inOrder(await linksTo(client, [recordType]), async (field) => {
    const link = linkOf(field);

    if (!link) return;

    if ('pairs' in link) {
      await pairs(qualified(link.pairs), link.columns);

      return;
    }

    const table = await tableOf(client, field.recordType);

    if (table) await column(qualified(table), link.column);
  });
};

/** Clears the links core keeps to these records: how many links and pairs went. */
const clearLinks = async (client: Db, recordType: string, ids: string[]) => {
  const gone = sql`= any(${textArray(ids)})`;
  let cleared = 0;

  const count = (result: { rowCount: number | null }) => {
    cleared += result.rowCount ?? 0;
  };

  await eachLink(
    client,
    recordType,
    async (table, { theirs }) =>
      count(await client.execute(sql`delete from ${table} where ${theirs} ${gone}`)),
    async (table, link) =>
      count(await client.execute(sql`update ${table} set ${link} = null where ${link} ${gone}`)),
  );

  return cleared;
};

/**
 * A plugin's records are gone: the links core keeps to them (on core's records and custom
 * records, and their pairs) go too. 400 INVALID_REFERENCE for a type that isn't a plugin's;
 * 403 unless the caller is its plugin.
 */
export const removePluginRecords = async (
  client: Db,
  input: { recordType: string; recordIds: string[] },
) => {
  const recordType = await findRecordType(client, input.recordType);

  if (!recordType.plugin) {
    throw fail('INVALID_REFERENCE', 'Only a plugin’s records are removed this way', {
      field: 'recordType',
    });
  }

  assertRecordRight(recordType, 'update');

  return { removed: await clearLinks(client, input.recordType, input.recordIds) };
};

/**
 * Merged records: the kept one keeps its values, and each one it lacks comes from the first of
 * the others that has it (in `otherIds`' order); links to the others now point to it.
 */
export const mergeHostValues = async (
  client: Db,
  recordType: string,
  keepId: string,
  otherIds: string[],
) => {
  if (!otherIds.length) return;

  const table = await tableOf(client, recordType);

  if (table) {
    const t = qualified(table);
    const others = textArray(otherIds);
    const columns = (await fieldsOf(client, recordType)).flatMap(columnsOf);

    await client.execute(
      sql`insert into ${t} (record_id) values (${keepId}) on conflict do nothing`,
    );

    const filled = columns.map(({ name }) => {
      const column = sql.identifier(name);

      return sql`${column} = coalesce(${t}.${column}, (select g.${column} from gone g where g.${column} is not null order by array_position(${others}, g.record_id) limit 1))`;
    });

    // The others' rows go first, so a unique value can move to the kept record.
    await client.execute(
      filled.length
        ? sql`with gone as (delete from ${t} where record_id = any(${others}) returning *)
            update ${t} set ${sql.join(filled, sql`, `)} where record_id = ${keepId}`
        : sql`delete from ${t} where record_id = any(${others})`,
    );
  }

  await eachLink(
    client,
    recordType,
    async (pairs, { mine, theirs }) => {
      await client.execute(
        sql`insert into ${pairs} (${mine}, ${theirs}) select ${mine}, ${keepId} from ${pairs} where ${theirs} = any(${textArray(otherIds)}) on conflict do nothing`,
      );
      await client.execute(sql`delete from ${pairs} where ${theirs} = any(${textArray(otherIds)})`);
    },
    (other, link) =>
      client.execute(
        sql`update ${other} set ${link} = ${keepId} where ${link} = any(${textArray(otherIds)})`,
      ),
  );
};

interface CoreRecords {
  table: typeof customers | typeof companies | typeof products;
  /** Their type in the recycle bin; null when they have none. */
  binned: 'customer' | 'company' | null;
}

const CORE_RECORDS: Record<string, CoreRecords> = {
  'core.customer': { table: customers, binned: 'customer' },
  'core.company': { table: companies, binned: 'company' },
  'core.product': { table: products, binned: null },
};

/**
 * Whether row `r` names, in `id`, a core record deleted for good: not in its table, nor in the
 * recycle bin. Asked of many organisations at once, so it is looked for in the row's own.
 */
const goneFromCore = ({ table, binned }: CoreRecords, id: SQL) =>
  sql`not exists (select 1 from ${table} where ${table.orgId} = r.org_id and ${table.id} = ${id})${
    binned
      ? sql` and not exists (select 1 from ${trash} where ${trash.orgId} = r.org_id and ${trash.recordType} = ${binned} and ${trash.recordId} = ${id})`
      : sql``
  }`;

/** What outlived core's records in one table: its rows, or with `link` what that column holds. */
interface Leftovers extends DueRows {
  link?: SQL;
}

const SWEEP = 'cleanup: data extension values of removed records';

/** The tables that may hold values of core's records or links to them, every organisation's. */
const leftoversIn = async (tx: Db): Promise<Leftovers[]> => {
  const tables = await tx.select().from(dataTables);
  const links = await linksTo(tx, Object.keys(CORE_RECORDS));

  const nameOf = new Map(
    tables.map(({ orgId, recordType, tableName }) => [`${orgId} ${recordType}`, tableName]),
  );

  const values = tables.flatMap(({ orgId, recordType, tableName }) => {
    const core = CORE_RECORDS[recordType];

    return core
      ? [{ orgId, table: tableIn(orgId, tableName), where: goneFromCore(core, sql`r.record_id`) }]
      : [];
  });

  const held = links.flatMap((field) => {
    const { orgId, relation, recordType } = field;
    const core = CORE_RECORDS[relation?.targetRecordType ?? ''];
    const link = linkOf(field);

    if (!core || !link) return [];

    if ('pairs' in link) {
      const where = goneFromCore(core, sql`r.${link.columns.theirs}`);

      return [{ orgId, table: tableIn(orgId, link.pairs), where }];
    }

    const name = nameOf.get(`${orgId} ${recordType}`);
    const id = sql`r.${link.column}`;
    const where = sql`${id} is not null and ${goneFromCore(core, id)}`;

    return name ? [{ orgId, table: tableIn(orgId, name), where, link: link.column }] : [];
  });

  return [...values, ...held];
};

/**
 * Housekeeping, every organisation's: values and links of core records deleted for good. Each
 * table commits on its own, so the job holds one organisation's locks at a time: one transaction
 * over all of them would fill Postgres's lock table and fail other organisations' requests.
 */
export const sweepRemovedRecords = async () => {
  const leftovers = await withSystem(SWEEP, leftoversIn);

  await inOrder(await withDueRows(SWEEP, leftovers), ({ orgId, table, where, link }) =>
    withOrg(orgId, (tx) =>
      tx.execute(
        link
          ? sql`update ${table} r set ${link} = null where ${where}`
          : sql`delete from ${table} r where ${where}`,
      ),
    ),
  );
};
