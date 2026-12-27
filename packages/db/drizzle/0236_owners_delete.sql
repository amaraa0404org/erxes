ALTER TABLE "core_account_events" DROP CONSTRAINT "core_account_events_action_check";--> statement-breakpoint
ALTER TABLE "core_organizations" ADD COLUMN "deleted_by" text;--> statement-breakpoint
ALTER TABLE "core_account_events" ADD CONSTRAINT "core_account_events_action_check" CHECK ("core_account_events"."action" IN ('account.created', 'account.updated', 'account.signed_in', 'account.sign_in_failed', 'account.password_changed', 'account.method_connected', 'account.method_removed', 'account.passkey_added', 'account.passkey_removed', 'account.two_factor_enabled', 'account.two_factor_disabled', 'account.sessions_ended', 'account.workspace_deleted', 'account.workspace_restored'));--> statement-breakpoint
-- An owner may delete a closed organisation and restore it, and it is to be closed again then:
-- `closed_reason` says so. One closed before that column was there has none; empty is "no reason
-- known". Forced row level security shows the owner of the table nothing, so as the system role.
DO $$
DECLARE
  previous_role text := current_setting('role');
BEGIN
  IF row_security_active('core_entitlements') AND pg_has_role(current_user, 'erxes_core_system', 'SET') THEN
    SET LOCAL ROLE erxes_core_system;
  END IF;

  IF row_security_active('core_entitlements') THEN
    RAISE EXCEPTION 'Migration 0236 needs access to all organisations. Run as a login that can SET ROLE erxes_core_system or bypass row level security.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE core_entitlements e
  SET closed_reason = ''
  FROM core_organizations o
  WHERE o.id = e.org_id AND o.deleted_at IS NULL AND e.org_status <> 'active' AND e.closed_reason IS NULL;

  -- Other migrations share this transaction, possibly under an explicit SET ROLE.
  IF current_setting('role') <> previous_role THEN
    PERFORM set_config('role', previous_role, true);
  END IF;
END $$;
