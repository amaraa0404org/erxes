import { closeDb, configureDb, type MigrationSteps, rootDb, runMigrations } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { config } from '~/config';
import { noteBlockText } from '~/modules/activities/noteBlockText';
import { splitConnectionValues } from '~/modules/integrations/splitConnectionValues';
import { nameAccounts } from '~/modules/personal/usernameMigration';
import { runtimeRoleSql } from './runtimeRole';

/**
 * Applies core's migrations as the owner (DATA_MIGRATION_URL, else DATA_URL, never as
 * DATA_ROLE), then grants DATA_RUNTIME_ROLE core's tables, making it when DATA_ROLE is the same. Returns the applied tags and
 * closes its pool, so the caller configures its own.
 */
export const MIGRATION_STEPS: MigrationSteps = {
  '0119_connection_settings': splitConnectionValues,
  '0172_note_block_text': noteBlockText,
  '0225_usernames': nameAccounts,
};

export const migrateAsOwner = async (applicationName: string) => {
  configureDb({
    ...config.data,
    url: config.data.migrationUrl ?? config.data.url,
    role: undefined,
    applicationName,
  });

  try {
    const applied = await runMigrations(MIGRATION_STEPS);
    const runtime = config.data.runtimeRole;

    if (runtime) {
      // The owner's login acts as it (DATA_ROLE), so nobody else makes it.
      if (runtime === config.data.role) {
        await rootDb().execute(sql.raw(runtimeRoleSql(runtime)));
        await rootDb().execute(sql`grant ${sql.identifier(runtime)} to current_user`);
      }

      await rootDb().execute(sql`select core_grant_runtime(${runtime})`);
    }

    return { applied, granted: runtime };
  } finally {
    await closeDb();
  }
};
