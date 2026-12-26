/**
 * The database role of a sign-in server at its own address (`SIGN_IN_FOR`):
 *   pnpm db:sign-in-role erxes_sign_in
 *
 * It reaches people's accounts and their sign-ins, and nothing of any workspace. Prints a new
 * password once; `--keep-password` only grants. Run it as the owner, after `pnpm db:migrate`.
 */
import { configureDb, rootDb } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { parseArgs } from 'node:util';
import { config } from '~/config';
import { randomToken } from '~/lib/crypto';
import { signInRoleSql } from '~/modules/signInServer/signInRole';
import { runCli, say } from './cli';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { 'keep-password': { type: 'boolean', default: false } },
});

const main = async () => {
  const [role] = positionals;

  if (!role) throw new Error('Usage: pnpm db:sign-in-role <role name> [--keep-password]');

  const password = values['keep-password'] ? undefined : randomToken(24);

  configureDb({
    ...config.data,
    url: config.data.migrationUrl ?? config.data.url,
    role: undefined,
  });
  await rootDb().execute(sql.raw(signInRoleSql(role, password)));

  say(
    password
      ? `Role ${role} is ready. Its password (shown once):\n\n  ${password}\n`
      : `Role ${role} is granted; its login and password are unchanged.`,
  );
};

runCli(main);
