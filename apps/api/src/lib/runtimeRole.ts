import { runtimeRole } from '@erxes/core-db';

/** Creates the API's runtime role if it is missing: a login without a password, no BYPASSRLS. */
export const runtimeRoleSql = (role: string) => {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(role)) throw new Error(`invalid role name: ${role}`);

  return `
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN
        CREATE ROLE ${role} LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
      END IF;
    END $$;
  `;
};

/**
 * Tenant isolation relies on row level security: a role that bypasses it (superuser, BYPASSRLS)
 * turns it off, so nothing starts as one.
 */
export const refuseBypassingRole = async () => {
  const role = await runtimeRole();

  if (role.bypassesRls) {
    throw new Error(
      `the database role "${role.name}" bypasses row level security: tenant isolation is off. Set DATA_ROLE and DATA_RUNTIME_ROLE to a runtime role (.env.example), or DATA_URL to its login (pnpm db:grant <role>).`,
    );
  }
};
