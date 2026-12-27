ALTER TABLE "core_organizations" ADD COLUMN "last_used_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "core_organizations" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
-- The best that is known of the time before; null where nobody ever came. Forced row level security
-- shows the owner of the tables nothing, so as the system role.
DO $$
DECLARE
  previous_role text := current_setting('role');
BEGIN
  IF row_security_active('core_audit_logs') AND pg_has_role(current_user, 'erxes_core_system', 'SET') THEN
    SET LOCAL ROLE erxes_core_system;
  END IF;

  IF row_security_active('core_audit_logs') THEN
    RAISE EXCEPTION 'Migration 0238 needs access to all organisations. Run as a login that can SET ROLE erxes_core_system or bypass row level security.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE core_organizations o
  SET last_used_at = greatest(
    -- What its people did in a browser. A program with somebody's key doesn't call itself Mozilla.
    (
      SELECT max(a.created_at) FROM core_audit_logs a
      WHERE a.org_id = o.id AND a.actor_type = 'user' AND a.source = 'core'
        AND a.user_agent LIKE 'Mozilla/%' AND a.metadata -> 'agent' IS NULL
        AND NOT EXISTS (SELECT 1 FROM core_users u WHERE u.org_id = o.id AND u.id = a.actor_id AND u.is_support)
    ),
    -- Making it, or coming into it.
    (SELECT max(m.created_at) FROM core_account_members m WHERE m.org_id = o.id),
    -- A session tells when a person used erxes, not where: of those who have only this one.
    (
      SELECT max(s.updated_at) FROM core_account_members m
      JOIN core_account_sessions s ON s.account_id = m.account_id
      WHERE m.org_id = o.id AND coalesce(s.app, 'erxes') = 'erxes'
        AND NOT EXISTS (
          SELECT 1 FROM core_account_members other
          WHERE other.account_id = m.account_id AND other.org_id <> o.id
        )
    )
  );

  -- Other migrations share this transaction, possibly under an explicit SET ROLE.
  IF current_setting('role') <> previous_role THEN
    PERFORM set_config('role', previous_role, true);
  END IF;
END $$;
