-- What changed for a person rather than in one organisation: `invitations` to them, by their account
-- or their email, or the `workspaces` they work in. The email goes hashed: signals reach every server.
CREATE FUNCTION core_live_person(p_org_id text, p_topic text, p_account_id text, p_email text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_account_id IS NULL AND p_email IS NULL THEN RETURN; END IF;
  PERFORM pg_notify('core_live', json_build_object(
    'o', p_org_id, 'k', 'person', 't', p_topic, 'a', p_account_id,
    'e', encode(sha256(convert_to(lower(p_email), 'UTF8')), 'hex'))::text);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION core_live_person(text, text, text, text) FROM PUBLIC;
--> statement-breakpoint
-- A new link: they were invited, or invited again.
CREATE FUNCTION core_auth_tokens_live() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM core_live_person(u.org_id, 'invitations', u.invited_account_id, u.email)
  FROM core_users u WHERE u.org_id = NEW.org_id AND u.id = NEW.user_id;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER core_auth_tokens_live AFTER INSERT ON core_auth_tokens
  FOR EACH ROW WHEN (NEW.purpose = 'invite') EXECUTE FUNCTION core_auth_tokens_live();
--> statement-breakpoint
-- The invitation was answered, withdrawn or changed.
CREATE FUNCTION core_users_invitations_live() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM core_live_person(OLD.org_id, 'invitations', OLD.invited_account_id, OLD.email);
  IF TG_OP = 'UPDATE' AND (NEW.email IS DISTINCT FROM OLD.email
    OR NEW.invited_account_id IS DISTINCT FROM OLD.invited_account_id) THEN
    PERFORM core_live_person(NEW.org_id, 'invitations', NEW.invited_account_id, NEW.email);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER core_users_invitations_live_update AFTER UPDATE ON core_users
  FOR EACH ROW WHEN ((OLD.status = 'invited' OR NEW.status = 'invited') AND (
    OLD.status IS DISTINCT FROM NEW.status OR OLD.role IS DISTINCT FROM NEW.role
    OR OLD.email IS DISTINCT FROM NEW.email OR OLD.can_sign_in IS DISTINCT FROM NEW.can_sign_in
    OR OLD.invited_account_id IS DISTINCT FROM NEW.invited_account_id))
  EXECUTE FUNCTION core_users_invitations_live();
--> statement-breakpoint
CREATE TRIGGER core_users_invitations_live_delete AFTER DELETE ON core_users
  FOR EACH ROW WHEN (OLD.status = 'invited') EXECUTE FUNCTION core_users_invitations_live();
--> statement-breakpoint
-- The person joined, left or was added to a workspace.
CREATE FUNCTION core_account_members_live() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM core_live_person(OLD.org_id, 'workspaces', OLD.account_id);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM core_live_person(NEW.org_id, 'workspaces', NEW.account_id);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER core_account_members_live AFTER INSERT OR UPDATE OR DELETE ON core_account_members
  FOR EACH ROW EXECUTE FUNCTION core_account_members_live();
--> statement-breakpoint
-- The member they are there was turned off or on, or signed out everywhere.
CREATE FUNCTION core_users_workspaces_live() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM core_live_person(m.org_id, 'workspaces', m.account_id)
  FROM core_account_members m WHERE m.org_id = NEW.org_id AND m.user_id = NEW.id;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER core_users_workspaces_live AFTER UPDATE ON core_users
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status
    OR OLD.can_sign_in IS DISTINCT FROM NEW.can_sign_in
    OR OLD.session_version IS DISTINCT FROM NEW.session_version)
  EXECUTE FUNCTION core_users_workspaces_live();
