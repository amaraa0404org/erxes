import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { useExtensions } from '~/extensions/extensions';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { pluginRoleSql } from '~/modules/plugins/pluginRole';
import { adminDb, dbError, testDatabaseUrl, useTestDatabase } from './db';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { makeDue, settle } from './settle';
import { useTwoOrgs } from './support';

/**
 * A plugin that does all a plugin may do to keep its rows: a guard for the statement and one for
 * the row, a log that writes about each deleted row and comes first by name, a policy that hides
 * rows, tables without org_id, and tables that hold each other.
 */
const INN = `
  GRANT erxes_plugin_inn TO current_user;
  SET ROLE erxes_plugin_inn;
  CREATE TABLE inn_audit (id bigserial PRIMARY KEY, org_id text NOT NULL, line text NOT NULL);
  CREATE TABLE inn_guests (id text PRIMARY KEY, org_id text NOT NULL, name text NOT NULL, friend_id text REFERENCES inn_guests (id));
  CREATE TABLE inn_bills (id text PRIMARY KEY, org_id text NOT NULL, guest_id text NOT NULL REFERENCES inn_guests (id) ON DELETE RESTRICT);
  CREATE TABLE inn_adjustments (id text PRIMARY KEY, org_id text NOT NULL);
  CREATE TABLE inn_hidden (id text PRIMARY KEY, org_id text NOT NULL);
  CREATE TABLE inn_links (token text PRIMARY KEY, org_of text NOT NULL);
  CREATE TABLE inn_notes (id text PRIMARY KEY, bill_id text NOT NULL REFERENCES inn_bills (id) ON DELETE CASCADE);
  CREATE TABLE inn_note_lines (id text PRIMARY KEY, note_id text NOT NULL REFERENCES inn_notes (id));
  SELECT core_enable_tenant_rls(t) FROM unnest(ARRAY['inn_audit', 'inn_guests', 'inn_bills', 'inn_adjustments', 'inn_hidden']) t;
  CREATE POLICY inn_secret ON inn_hidden AS RESTRICTIVE USING (current_setting('inn.key', true) = 'open') WITH CHECK (true);
  CREATE FUNCTION inn_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;
  CREATE FUNCTION inn_log() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    INSERT INTO inn_audit (org_id, line) VALUES (OLD.org_id, OLD.name || ' was deleted');
    RETURN NULL;
  END $$;
  CREATE TRIGGER inn_adjustments_guard BEFORE UPDATE OR DELETE ON inn_adjustments FOR EACH STATEMENT EXECUTE FUNCTION inn_refuse();
  CREATE TRIGGER inn_bills_guard BEFORE DELETE ON inn_bills FOR EACH ROW EXECUTE FUNCTION inn_refuse();
  CREATE TRIGGER inn_audit_guard BEFORE UPDATE OR DELETE ON inn_audit FOR EACH ROW EXECUTE FUNCTION inn_refuse();
  CREATE TRIGGER inn_guests_log AFTER DELETE ON inn_guests FOR EACH ROW EXECUTE FUNCTION inn_log();
  RESET ROLE;
`;

/** The same rows for an organisation, their ids starting with `p`. */
const fill = (orgId: string, p: string) => `
  INSERT INTO inn_audit (org_id, line) VALUES ('${orgId}', 'Bat arrived');
  INSERT INTO inn_guests VALUES ('${p}1', '${orgId}', 'Bat', NULL), ('${p}2', '${orgId}', 'Dulam', '${p}1');
  UPDATE inn_guests SET friend_id = '${p}2' WHERE id = '${p}1';
  INSERT INTO inn_bills VALUES ('${p}1', '${orgId}', '${p}1');
  INSERT INTO inn_adjustments VALUES ('${p}1', '${orgId}');
  INSERT INTO inn_hidden VALUES ('${p}1', '${orgId}');
  INSERT INTO inn_links VALUES ('${p}1', '${orgId}');
  INSERT INTO inn_notes VALUES ('${p}1', '${p}1');
  INSERT INTO inn_note_lines VALUES ('${p}1', '${p}1');
`;

const run = (statement: string) => adminDb().execute(sql.raw(statement));

/** Every row of the database that has `text` somewhere in it, by table. */
const rowsWith = async (text: string) => {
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

/** The error a statement fails with for one of the roles code runs as, or null. */
const failsAs = async (role: string, statement: string) => {
  const client = new Client({ connectionString: testDatabaseUrl() });

  await client.connect();

  try {
    await client.query(`SET ROLE ${role}`);
    await client.query(statement);

    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  } finally {
    await client.end();
  }
};

const purge = (orgId: string) =>
  dbError(adminDb().execute(sql`select core_purge_organization(${orgId})`));

describe('removing a workspace for good', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const told: string[] = [];

  beforeAll(async () => {
    useExtensions([
      { name: 'store', workspaces: { removed: async (orgId) => void told.push(orgId) } },
    ]);
    await run(pluginRoleSql('inn'));
    await run(INN);
    await run(fill(t.ids.org, 'a'));
    await run(fill(t.ids.otherOrg, 'b'));
    await t.owner().customers.create({ firstName: 'Saraa' });
    await t.other().customers.create({ firstName: 'Tuya' });
    await settle();
  });

  afterAll(() => useExtensions([]));

  it('is the only way past a guard: a plugin and the API can not switch it off', async () => {
    for (const role of ['erxes_plugin_inn', TEST_RUNTIME_ROLE, 'erxes_core_system']) {
      expect(await failsAs(role, `SET session_replication_role = replica`)).toMatch(
        /permission denied to set parameter/,
      );
    }

    expect(
      await failsAs('erxes_plugin_inn', `SELECT core_purge_organization('${t.ids.org}')`),
    ).toMatch(/permission denied for function/);

    const asOwn = `SET app.org_id = '${t.ids.org}'; SET core.audit_prune = 'on';`;

    for (const table of ['inn_adjustments', 'inn_bills', 'inn_audit']) {
      expect(await failsAs('erxes_plugin_inn', `${asOwn} DELETE FROM ${table}`)).toBe(
        `${table} is append-only`,
      );
    }
  });

  it('changes nothing when a row of another organisation points at one of its own', async () => {
    const before = await rowsWith(t.ids.org);

    await run(`INSERT INTO inn_guests VALUES ('b9', '${t.ids.otherOrg}', 'Stray', 'a1')`);
    expect(await purge(t.ids.org)).toMatch(/another organisation points at one of inn_guests/);
    await run(`UPDATE inn_guests SET friend_id = NULL WHERE id = 'b9'`);
    expect(await rowsWith(t.ids.org)).toEqual(before);
  });

  it('refuses a trigger that runs even with triggers off', async () => {
    await run(`ALTER TABLE inn_guests ENABLE ALWAYS TRIGGER inn_guests_log`);
    expect(await purge(t.ids.org)).toMatch(/even with triggers off: inn_guests_log on inn_guests/);
    await run(`ALTER TABLE inn_guests ENABLE TRIGGER inn_guests_log`);
  });

  it('leaves no row of it in any table, and the other workspace as it was', async () => {
    const others = await rowsWith(t.ids.otherOrg);

    expect(Object.keys(await rowsWith(t.ids.org))).toEqual(
      expect.arrayContaining(['core_audit_logs', 'core_queue.job_common', 'inn_links']),
    );

    await allWorkspaces.remove(t.ids.org, { now: true });
    await settle();

    // The two that remain are the removal itself: done, and once more a day later.
    const left = await rowsWith(t.ids.org);

    expect(Object.keys(left)).toEqual(['core_queue.job_common']);
    expect(left['core_queue.job_common']).toHaveLength(2);
    expect(left['core_queue.job_common']?.join()).not.toMatch(/Saraa/);
    expect(await rowsWith(t.ids.otherOrg)).toEqual(others);
    expect(told).toEqual([t.ids.org]);

    const { rows } = await adminDb().execute<{ id: string }>(
      sql`select id from inn_notes union all select id from inn_note_lines`,
    );

    expect(rows.map((row) => row.id)).toEqual(['b1', 'b1']);
  });

  it('looks again later and takes what a request under way still wrote', async () => {
    await run(`INSERT INTO inn_guests VALUES ('a7', '${t.ids.org}', 'Late', NULL)`);
    await makeDue();
    await settle();

    const left = await rowsWith(t.ids.org);

    expect(Object.keys(left)).toEqual(['core_queue.job_common']);
    expect(left['core_queue.job_common']).toHaveLength(1);
  });
});
