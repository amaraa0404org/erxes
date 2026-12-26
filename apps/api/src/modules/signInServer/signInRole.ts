import { escapeIdentifier, escapeLiteral } from 'pg';
import { APPS_SQL, END_APP_SQL } from '../personal/appsSql';

/** What the sign-in server's `withSystem` acts as (`DbOptions.systemRole`). */
export const SIGN_IN_SYSTEM_ROLE = 'erxes_sign_in_system';

/** What a sign-in reads, writes and is done with; row level security shows the login one account at a time. */
const TABLES = `core_account_sessions, core_account_identities,
    core_account_two_factors, core_account_passkeys, core_account_verifications, core_account_codes`;

const FUNCTIONS = [
  'core_sign_in_person(text)',
  'core_sign_in_apps(text)',
  'core_sign_in_end_app(text, text, text, text, text)',
];

/**
 * SQL that creates (or updates) the sign-in server's own database role: people's accounts and how
 * they sign in, and no workspace, member or business record. Three functions answer what the
 * sign-in pages need of the workspaces, for one person at a time: whether an email is known and its
 * name, the apps they let in (its name, the workspace's name and the date), and ending one of those.
 * `roleName` is the login.
 */
export const signInRoleSql = (roleName: string, password?: string) => {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(roleName)) {
    throw new Error(`Invalid role name ${JSON.stringify(roleName)}`);
  }

  const role = escapeIdentifier(roleName);

  return `
    DO $role$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${SIGN_IN_SYSTEM_ROLE}') THEN
        CREATE ROLE ${SIGN_IN_SYSTEM_ROLE} NOLOGIN BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${escapeLiteral(roleName)}) THEN
        CREATE ROLE ${role} ${password ? 'LOGIN' : 'NOLOGIN'} NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      END IF;
    END $role$;
    ${password ? `ALTER ROLE ${role} LOGIN PASSWORD ${escapeLiteral(password)};` : ''}

    -- It may act as the system role (SET), but doesn't hold its rights by default.
    GRANT ${SIGN_IN_SYSTEM_ROLE} TO ${role} WITH INHERIT FALSE, SET TRUE;

    GRANT USAGE ON SCHEMA public TO ${role}, ${SIGN_IN_SYSTEM_ROLE};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ${TABLES} TO ${role}, ${SIGN_IN_SYSTEM_ROLE};
    -- Nobody's account is deleted by signing in, and its own log is only added to.
    GRANT SELECT, INSERT, UPDATE ON core_accounts TO ${role}, ${SIGN_IN_SYSTEM_ROLE};
    GRANT SELECT, INSERT ON core_account_events TO ${role}, ${SIGN_IN_SYSTEM_ROLE};
    GRANT SELECT, INSERT, UPDATE, DELETE ON core_rate_limits TO ${role};

    CREATE OR REPLACE FUNCTION core_sign_in_person(p_email text)
    RETURNS TABLE (known boolean, full_name text)
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
      WITH members AS (
        SELECT u.status, u.full_name, u.created_at,
          u.status = 'active' AND u.can_sign_in AND u.kind = 'member' AND NOT u.is_support AS signs_in
        FROM core_users u
        JOIN core_organizations o ON o.id = u.org_id AND o.deleted_at IS NULL
        WHERE lower(u.email) = p_email
      )
      SELECT coalesce(bool_or(signs_in OR status = 'invited'), false),
        (array_agg(full_name ORDER BY created_at) FILTER (WHERE signs_in AND full_name IS NOT NULL))[1]
      FROM members
    $$;

    CREATE OR REPLACE FUNCTION core_sign_in_apps(p_account_id text)
    RETURNS TABLE (family_id text, client_id text, workspace text, name text, created_at timestamptz)
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
      WITH person AS (SELECT p_account_id AS account_id) ${APPS_SQL}
    $$;

    CREATE OR REPLACE FUNCTION core_sign_in_end_app(
      p_account_id text, p_family_id text, p_log_id text, p_ip text, p_user_agent text)
    RETURNS TABLE (client_id text)
    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
      WITH person AS (
        SELECT p_account_id AS account_id, p_family_id AS family_id,
          p_log_id AS log_id, p_ip AS ip, p_user_agent AS user_agent
      ), ${END_APP_SQL}
    $$;

    -- They reach every workspace as core's own system work does.
    GRANT CREATE ON SCHEMA public TO erxes_core_system;
    ${FUNCTIONS.map((name) => `ALTER FUNCTION ${name} OWNER TO erxes_core_system;`).join('\n')}
    REVOKE CREATE ON SCHEMA public FROM erxes_core_system;
    REVOKE ALL ON FUNCTION ${FUNCTIONS.join(', ')} FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION ${FUNCTIONS.join(', ')} TO ${SIGN_IN_SYSTEM_ROLE};
  `;
};
