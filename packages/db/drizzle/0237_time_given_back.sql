ALTER TABLE "core_entitlements" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
-- Since when an organisation is closed, whoever closes it: at its opening, `timeBack.ts` adds the
-- time that was lost to what waits for a person.
CREATE FUNCTION core_closed_since() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.org_status = 'active' THEN
    NEW.closed_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.org_status = 'active' THEN
    NEW.closed_at := now();
  END IF;

  RETURN NEW;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION core_closed_since() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER core_closed_since BEFORE INSERT OR UPDATE OF org_status ON core_entitlements
  FOR EACH ROW EXECUTE FUNCTION core_closed_since();
--> statement-breakpoint
-- One closed before this: since its deletion, or as far as anybody knows since now. Forced row level
-- security shows the owner of the table nothing, so as the system role.
DO $$
DECLARE
  previous_role text := current_setting('role');
BEGIN
  IF row_security_active('core_entitlements') AND pg_has_role(current_user, 'erxes_core_system', 'SET') THEN
    SET LOCAL ROLE erxes_core_system;
  END IF;

  IF row_security_active('core_entitlements') THEN
    RAISE EXCEPTION 'Migration 0237 needs access to all organisations. Run as a login that can SET ROLE erxes_core_system or bypass row level security.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE core_entitlements e
  SET closed_at = coalesce(o.deleted_at, now())
  FROM core_organizations o
  WHERE o.id = e.org_id AND e.org_status <> 'active';

  -- Other migrations share this transaction, possibly under an explicit SET ROLE.
  IF current_setting('role') <> previous_role THEN
    PERFORM set_config('role', previous_role, true);
  END IF;
END $$;
