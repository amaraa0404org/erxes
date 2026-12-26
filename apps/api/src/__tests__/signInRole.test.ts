import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { SIGN_IN_SYSTEM_ROLE } from '~/modules/signInServer/signInRole';
import { adminDb, dbError, useTestDatabase } from './db';
import { TEST_SIGN_IN_ROLE } from './globalSetup';

const EVERY = 'delete insert select update';

const REACH = {
  core_account_codes: EVERY,
  core_account_events: 'insert select',
  core_account_identities: EVERY,
  core_account_passkeys: EVERY,
  core_account_sessions: EVERY,
  core_account_two_factors: EVERY,
  core_account_verifications: EVERY,
  core_accounts: 'insert select update',
};

/** Each table, view or sequence of the database a role may use, and what for. */
const reachOf = async (role: string) => {
  const { rows } = await adminDb().execute<{ name: string; may: string }>(sql`
    select relname as name, string_agg(may, ' ' order by may) as may
    from pg_class, unnest(string_to_array(${EVERY}, ' ')) as may
    where relnamespace = 'public'::regnamespace and position(relkind::text in 'iISc') = 0
      and has_table_privilege(${role}, pg_class.oid, may)
    group by relname
  `);

  return Object.fromEntries(rows.map(({ name, may }) => [name, may]));
};

/** The functions that work with their owner's rights which a role may call by itself. */
const functionsOf = async (role: string) => {
  const { rows } = await adminDb().execute<{ name: string }>(sql`
    select proname as name from pg_proc
    where prosecdef and prorettype <> 'trigger'::regtype
      and has_function_privilege(${role}, oid, 'execute')
  `);

  return rows.map(({ name }) => name);
};

describe('the database role of a sign-in server', () => {
  useTestDatabase();

  it('reaches people’s accounts and nothing of any workspace', async () => {
    expect(await reachOf(SIGN_IN_SYSTEM_ROLE)).toEqual(REACH);
    expect(await reachOf(TEST_SIGN_IN_ROLE)).toEqual({ ...REACH, core_rate_limits: EVERY });
    expect(await functionsOf(TEST_SIGN_IN_ROLE)).toEqual([]);
    expect((await functionsOf(SIGN_IN_SYSTEM_ROLE)).toSorted()).toEqual([
      'core_sign_in_apps',
      'core_sign_in_end_app',
      'core_sign_in_person',
    ]);
  });

  it('becomes no other role, and sees no account without saying whose it is', async () => {
    const { rows } = await adminDb().execute(sql`
      select rolname from pg_roles
      where pg_has_role(${TEST_SIGN_IN_ROLE}, oid, 'member') and rolname <> ${TEST_SIGN_IN_ROLE}
    `);

    expect(rows).toEqual([{ rolname: SIGN_IN_SYSTEM_ROLE }]);

    await adminDb().transaction(async (tx) => {
      await tx.execute(
        sql`insert into core_accounts (id, email) values ('0199b1f0-0000-7000-8000-000000000001', 'someone@example.test')`,
      );
      await tx.execute(sql`set local role ${sql.identifier(TEST_SIGN_IN_ROLE)}`);
      expect((await tx.execute(sql`select id from core_accounts`)).rows).toEqual([]);
    });

    const members = adminDb().transaction(async (tx) => {
      await tx.execute(sql`set local role ${sql.identifier(TEST_SIGN_IN_ROLE)}`);
      await tx.execute(sql`select email from core_users`);
    });

    expect(await dbError(members)).toBe('permission denied for table core_users');
  });
});
