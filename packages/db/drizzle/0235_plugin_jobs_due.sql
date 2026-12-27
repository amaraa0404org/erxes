-- Which of these organisations have something to do: the answer to an
-- `onlyWhenDue` job's question (the plugin SDK's dueOrganizations). It asks
-- `p_question`, a condition in SQL, in one organisation after the other, as
-- the role that calls it: row level security shows the condition that
-- organisation's rows and no others. Planned once for all of them, as planning
-- costs more than asking. Not SECURITY DEFINER: the condition is the caller's.
CREATE FUNCTION core_due_in(p_org_ids text[], p_question text) RETURNS SETOF text
LANGUAGE plpgsql
SET search_path = public, pg_temp
SET app.org_id TO ''
SET jit = off
AS $$
DECLARE
  v_org text;
  v_due boolean;
BEGIN
  -- One a cancelled call left on this connection.
  IF EXISTS (SELECT 1 FROM pg_prepared_statements WHERE name = 'core_due_question') THEN
    DEALLOCATE core_due_question;
  END IF;
  EXECUTE 'PREPARE core_due_question AS SELECT (' || p_question || ')';
  FOREACH v_org IN ARRAY p_org_ids LOOP
    PERFORM set_config('app.org_id', v_org, true);
    BEGIN
      EXECUTE 'EXECUTE core_due_question' INTO v_due;
    -- A value the condition can't use, such as a time zone Postgres doesn't
    -- know, is this organisation's alone: its job looks at it, the others go on.
    EXCEPTION WHEN data_exception THEN
      v_due := true;
    END;
    IF v_due THEN
      RETURN NEXT v_org;
    END IF;
  END LOOP;
  DEALLOCATE core_due_question;
END $$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION core_due_in FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE
  r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname ~ '^erxes_plugin_[a-z_][a-z0-9_]*$' LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION core_due_in TO %I', r);
  END LOOP;
END $$;
