/**
 * The apps (OAuth, MCP) people let into their workspaces. A sign-in server's database role reaches
 * no workspace, so these two statements are functions there (`signInRole.ts`); core runs the same
 * text itself. Both read who asks from `person`.
 */

/** Of `person(account_id)`: what each connection is called, where it works and since when. */
export const APPS_SQL = `
  SELECT t.family_id, t.client_id, o.name AS workspace,
    coalesce(k.name, c.name, p.manifest->>'title', p.name) AS name,
    (SELECT min(f.created_at) FROM core_oauth_refresh_tokens f
      WHERE f.org_id = t.org_id AND f.family_id = t.family_id) AS created_at
  FROM person
  JOIN core_account_members m ON m.account_id = person.account_id
  JOIN core_organizations o ON o.id = m.org_id AND o.deleted_at IS NULL
  JOIN core_users u ON u.org_id = m.org_id AND u.id = m.user_id AND u.status = 'active'
  JOIN core_oauth_refresh_tokens t ON t.org_id = u.org_id AND t.user_id = u.id
    AND t.session_version = u.session_version
    AND t.revoked_at IS NULL AND t.used_at IS NULL AND t.expires_at > now()
  LEFT JOIN core_api_keys k ON k.org_id = t.org_id AND k.id = t.client_id AND k.type = 'oauth'
  LEFT JOIN core_oauth_clients c ON c.id = t.client_id
  LEFT JOIN core_plugins p ON p.name = t.client_id`;

/**
 * Of `person(account_id, family_id, log_id, ip, user_agent)`: ends one connection and writes it in
 * the workspace's audit log, as `auth.app_revoked`. Answers its client; no row when it isn't theirs.
 */
export const END_APP_SQL = `
  ended AS (
    UPDATE core_oauth_refresh_tokens t SET revoked_at = now()
    FROM person JOIN core_account_members m ON m.account_id = person.account_id
    WHERE t.org_id = m.org_id AND t.user_id = m.user_id
      AND t.family_id = person.family_id AND t.revoked_at IS NULL
    RETURNING t.org_id, t.user_id, t.client_id
  ), logged AS (
    INSERT INTO core_audit_logs
      (id, org_id, actor_type, actor_id, action, target_type, target_id, target_label, ip, user_agent)
    SELECT person.log_id, one.org_id, 'user', one.user_id, 'auth.app_revoked', 'oauth',
      person.family_id, one.client_id, person.ip, person.user_agent
    FROM person, (SELECT * FROM ended LIMIT 1) one
  )
  SELECT client_id FROM ended LIMIT 1`;
