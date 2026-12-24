-- core_purge_organization deletes the rows before the organisation, so a checkpoint must go under
-- core.audit_prune too, as the audit log's entries do.
CREATE OR REPLACE FUNCTION core_audit_checkpoints_protect() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND (current_setting('core.audit_prune', true) = 'on'
     OR NOT EXISTS (SELECT 1 FROM core_organizations WHERE id = OLD.org_id)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'core_audit_checkpoints is append-only';
END $$;
