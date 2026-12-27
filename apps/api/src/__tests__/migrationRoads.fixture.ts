import { Journal, migrationsFolder } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The last migration both branches have, and what each ran after it before they met. */
const SHARED = 216;
const FIRST_OF_OURS = SHARED + 1;
const FIRST_OF_THEIRS = 240;
const FIRST_TOGETHER = 246;

const isOfBranch = {
  ours: (index: number) => index < FIRST_OF_THEIRS,
  theirs: (index: number) =>
    index < FIRST_OF_OURS || (index >= FIRST_OF_THEIRS && index < FIRST_TOGETHER),
};

/** The migrations as one branch had them before the two met. */
export const folderOf = (branch: keyof typeof isOfBranch) => {
  const from = migrationsFolder();
  const folder = mkdtempSync(join(tmpdir(), `migrations-${branch}-`));
  const journal = Journal.parse(JSON.parse(readFileSync(join(from, 'meta/_journal.json'), 'utf8')));
  const entries = journal.entries.filter((_, index) => isOfBranch[branch](index));

  mkdirSync(join(folder, 'meta'));

  for (const { tag } of entries) cpSync(join(from, `${tag}.sql`), join(folder, `${tag}.sql`));
  writeFileSync(
    join(folder, 'meta/_journal.json'),
    JSON.stringify({
      entries: entries.map((entry, idx) => ({ ...entry, idx, version: '7', breakpoints: true })),
    }),
  );

  return folder;
};

const MANIFEST = JSON.stringify({ title: 'HR', version: '1', jobs: [{ name: 'mail.sync' }] });

/** What both branches could hold, in the tables their migrations touch. */
const SHARED_ROWS = [
  `insert into core_organizations (id, subdomain, name) values ('acme', 'acme', 'Acme'), ('shut', 'shut', 'Shut')`,
  `insert into core_entitlements (org_id, org_status, fetched_at) values
    ('acme', 'active', now()), ('shut', 'suspended', now())`,
  `insert into core_roles (org_id, key, name, permissions, grantable_permissions) values
    ('acme', 'owner', 'Owner', '{*}', '{*}'), ('acme', 'sales', 'Sales', '{chat.use,contacts.read}', '{chat.use}')`,
  `insert into core_users (id, org_id, email, role, status) values
    ('bat', 'acme', 'bat@acme.example', 'owner', 'active'), ('zul', 'acme', 'zul@acme.example', 'sales', 'active'),
    ('new', 'acme', 'new@acme.example', 'sales', 'invited')`,
  `insert into core_chat_channels (id, org_id, kind, name, visibility, direct_key) values
    ('deals', 'acme', 'channel', 'Deals', 'public', null), ('two', 'acme', 'direct', null, 'private', 'bat:zul')`,
  `insert into core_chat_members (org_id, channel_id, user_id) values ('acme', 'two', 'bat'), ('acme', 'two', 'zul')`,
  `insert into core_chat_messages (id, org_id, channel_id, user_id, body) values ('hello', 'acme', 'two', 'bat', 'Сайн уу')`,
  `insert into core_payment_invoices
    (id, org_id, source, reference_type, reference_id, amount, currency, description, expires_at, method) values
    ('paid', 'acme', 'core', 'deal', 'one', 12000, 'MNT', 'Two bags', now(), 'cash')`,
  `insert into core_plugins (name, manifest) values ('hr', '${MANIFEST}')`,
  `insert into core_plugin_installations (org_id, plugin) values ('acme', 'hr'), ('shut', 'hr')`,
  `select core_queue.create_queue('plugin.job', '{"policy":"exclusive"}')`,
  `select core_plugin_job('hr', org, 'mail.sync', '{"box":1}', now(), 'one') from unnest(array['acme', 'shut']) org`,
];

const ROWS = {
  ours: [
    `insert into core_accounts (id, email, email_verified, username) values ('person', 'bat@acme.example', true, 'bat')`,
    `insert into core_account_members (org_id, account_id, user_id, session_version) values ('acme', 'person', 'bat', 1)`,
    `insert into core_plugin_versions (plugin, version, manifest) values ('hr', '1', '${MANIFEST}')`,
    `update core_organizations set logo_url = 'https://acme.example/logo.png', last_used_at = now() where id = 'acme'`,
  ],
  theirs: [
    `update core_entitlements set stripe_customer_id = 'cus_acme' where org_id = 'acme'`,
    `update core_entitlements set fetched_at = '1970-01-01T00:00:00Z' where org_id = 'shut'`,
    `insert into core_chat_channels (id, org_id, kind, name, visibility) values ('team', 'acme', 'group', 'Team', 'private')`,
    `insert into core_chat_messages (id, org_id, channel_id, user_id, body, reply_to_id) values
      ('answer', 'acme', 'two', 'zul', 'Сайн', 'hello')`,
    `update core_payment_invoices set kept_lines = '[{"name":"Bag","quantity":1}]' where id = 'paid'`,
    `insert into core_chat_calls (id, org_id, channel_id, kind, meeting_id, started_by) values
      ('ring', 'acme', 'two', 'voice', 'call-ring', 'bat')`,
    `insert into core_chat_call_people (org_id, call_id, user_id) values ('acme', 'ring', 'zul')`,
    `insert into core_product_label_settings (org_id, style, paper, width_mm, height_mm, sheet_columns, sheet_rows,
      sheet_margin_top_mm, sheet_margin_side_mm, sheet_column_gap_mm, sheet_row_gap_mm, show_name, show_price, show_code)
      values ('acme', 'barcode', 'roll', 40, 30, 3, 8, 0, 0, 0, 0, true, true, true)`,
  ],
};

export const fill = async (database: NodePgDatabase, branch: keyof typeof ROWS) => {
  for (const statement of [...SHARED_ROWS, ...ROWS[branch]])
    await database.execute(sql.raw(statement));
};

/**
 * Everything core's schema is, one line each, whatever order it came about in: columns, constraints,
 * indexes, functions, triggers, policies and rights (plugins' roles belong to the whole server).
 */
export const schemaOf = async (database: NodePgDatabase) => {
  const { rows } = await database.execute<{ line: string }>(sql`
    with space as (
      select oid from pg_namespace where nspname = 'public' or nspname = 'core_queue'
    ), relation as (
      select c.oid, c.oid::regclass::text as name, c.relkind, c.relrowsecurity, c.relforcerowsecurity,
        c.relacl from pg_class c
      where c.relnamespace in (select oid from space)
    ), rights as (
      select 'on ' || r.name as what, r.relacl as acl from relation r
      union all
      select 'on ' || p.oid::regprocedure, p.proacl from pg_proc p
      where p.pronamespace in (select oid from space)
    )
    select concat_ws(' ', 'table', name, relkind, relrowsecurity, relforcerowsecurity) as line
      from relation where relkind = 'r' or relkind = 'p'
    union all
    select concat_ws(' ', 'column', r.name, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull,
      a.attgenerated, pg_get_expr(d.adbin, d.adrelid))
      from pg_attribute a join relation r on r.oid = a.attrelid
      left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attnum > 0 and not a.attisdropped and (r.relkind = 'r' or r.relkind = 'p')
    union all
    select concat_ws(' ', 'constraint', r.name, k.conname, pg_get_constraintdef(k.oid))
      from pg_constraint k join relation r on r.oid = k.conrelid
    union all
    select pg_get_indexdef(oid) from relation where relkind = 'i'
    union all
    select pg_get_functiondef(p.oid) from pg_proc p
      where p.pronamespace in (select oid from space) and p.prokind = 'f'
        and not exists (select from pg_depend x where x.objid = p.oid and x.deptype = 'e')
    union all
    select pg_get_triggerdef(t.oid) from pg_trigger t join relation r on r.oid = t.tgrelid
      where not t.tgisinternal
    union all
    select concat_ws(' ', 'policy', tablename, policyname, cmd, roles::text, qual, with_check)
      from pg_policies where schemaname = 'public'
    union all
    select concat_ws(' ', 'right', pg_get_userbyid(g.grantee), g.privilege_type, what)
      from rights, aclexplode(acl) g
      where g.grantee = 0 or pg_get_userbyid(g.grantee) not like 'erxes_plugin_%'
    order by 1
  `);

  return rows.map(({ line }) => line);
};

type Row = Record<string, unknown>;

/** Every row of core's tables and of its queue, under a name of its own. */
export const rowsOf = async (database: NodePgDatabase) => {
  const { rows: tables } = await database.execute<{ name: string; keys: string[] }>(sql`
    select c.oid::regclass::text as name, array(
      select a.attname::text from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = c.oid and i.indisprimary order by a.attnum
    ) as keys
    from pg_class c
    where c.relkind = 'r' and (c.relnamespace = 'public'::regnamespace and c.relname like 'core\\_%'
      or c.oid = 'core_queue.job_common'::regclass)
    order by 1
  `);

  const found = new Map<string, Row>();

  for (const { name, keys } of tables) {
    const { rows } = await database.execute<{ row: Row }>(
      sql`select to_jsonb(t) as row from ${sql.raw(name)} t`,
    );

    for (const { row } of rows)
      found.set([name, ...keys.map((key) => String(row[key]))].join(' '), row);
  }

  return found;
};

/** What became of the rows there were: `<row>.<column>` with its new value, or that it is gone. */
export const changes = (before: Map<string, Row>, after: Map<string, Row>) =>
  Object.fromEntries(
    [...before].flatMap(([key, was]): [string, unknown][] => {
      const now = after.get(key);

      if (!now) return [[key, 'gone']];

      return Object.entries(was)
        .filter(([column, value]) => JSON.stringify(now[column]) !== JSON.stringify(value))
        .map(([column]) => [`${key}.${column}`, column in now ? now[column] : 'no column']);
    }),
  );
