-- Deletes an organisation and everything it has: its data extension schema, its rows in every
-- table, core's and plugins', its core_organizations row and its jobs, waiting and done.
--
-- Triggers are off while it runs (session_replication_role, for this call alone), so no plugin's
-- guard can refuse the removal and no plugin's log can write new rows about what goes. Only a
-- superuser, or a role granted that parameter, may switch them off: the function's owner can, the
-- API's role and a plugin's can't, so every guard holds for them. Foreign keys are triggers too, so
-- the function does their part: rows without org_id that hang on a deleted row go with it, and a
-- row of another organisation that points at this one's stops the removal.
--
-- A table's rows are found by org_id; a plugin's table without one gives up the rows that name the
-- organisation in any text column. row_security = off makes a policy that would hide a row an
-- error. At the end it looks again and fails when a row is left. Returns the rows it deleted.
CREATE OR REPLACE FUNCTION core_purge_organization(p_org_id text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
SET row_security = off AS $$
DECLARE
  v_role text := current_setting('session_replication_role');
  -- Every table that may have rows of the organisation, the condition that finds them, and those with some.
  v_tables regclass[];
  v_mine text[];
  v_used regclass[] := '{}';
  v_gone regclass[];
  v_next regclass[];
  v_fk record;
  v_problem text;
  v_found boolean;
  v_rows integer;
  v_deleted integer := 0;
BEGIN
  -- An id that is also an everyday word would match other rows in the tables without org_id.
  IF p_org_id IS NULL OR p_org_id !~ '^[A-Za-z0-9_-]{16,40}$' THEN
    RAISE EXCEPTION 'core_purge_organization: invalid organisation id %', p_org_id;
  END IF;
  IF NOT has_parameter_privilege('session_replication_role', 'SET') THEN
    RAISE EXCEPTION 'core_purge_organization: % may not switch triggers off', current_user
      USING HINT = format('As a superuser: GRANT SET ON PARAMETER session_replication_role TO %I', current_user);
  END IF;
  -- Waits for writes that are under way, whose foreign key holds this row, and keeps new ones out.
  PERFORM 1 FROM public.core_organizations WHERE id = p_org_id FOR UPDATE;

  SELECT array_agg(t.oid::regclass ORDER BY t.oid), array_agg(t.mine ORDER BY t.oid) INTO v_tables, v_mine
  FROM (
    SELECT c.oid, CASE
        WHEN c.relname = 'core_organizations' THEN 'id = $1'
        WHEN bool_or(a.attname = 'org_id') THEN 'org_id = $1'
        ELSE string_agg(format('%I = $1', a.attname), ' OR ')
      END AS mine
    FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND (c.relname = 'core_organizations' OR a.attname = 'org_id'
        OR (c.relname !~ '^core_' AND a.atttypid IN ('text'::regtype, 'varchar'::regtype)))
    GROUP BY c.oid, c.relname
  ) t;

  FOR i IN 1 .. cardinality(v_tables) LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %s)', v_tables[i], v_mine[i]) INTO v_found USING p_org_id;
    IF v_found THEN v_used := v_used || v_tables[i]; END IF;
  END LOOP;

  -- These run whatever session_replication_role says, as this function's owner.
  SELECT string_agg(format('%s on %s', always.name, always.relation), ', ') INTO v_problem
  FROM (
    SELECT tgname AS name, tgrelid::regclass AS relation FROM pg_trigger
    WHERE tgenabled IN ('A', 'R') AND tgtype & 8 = 8
    UNION ALL
    SELECT rulename, ev_class::regclass FROM pg_rewrite WHERE ev_type = '4'
  ) always
  JOIN pg_class c ON c.oid = always.relation AND c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
  WHERE c.oid = ANY (v_used) OR c.relispartition OR NOT EXISTS (
    SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped);
  IF v_problem IS NOT NULL THEN
    RAISE EXCEPTION 'core_purge_organization: these run even with triggers off: %', v_problem;
  END IF;

  FOR v_fk IN
    SELECT k.conname, k.conrelid::regclass AS child, k.confrelid::regclass AS parent, m.matched,
      CASE WHEN k.confrelid = 'public.core_organizations'::regclass THEN 'id' ELSE 'org_id' END AS key
    FROM pg_constraint k
    JOIN pg_attribute org ON org.attrelid = k.conrelid AND org.attname = 'org_id' AND NOT org.attisdropped
    CROSS JOIN LATERAL (
      SELECT string_agg(format('child.%I = parent.%I', c.attname, p.attname), ' AND ') AS matched
      FROM unnest(k.conkey, k.confkey) AS pair (child, parent)
      JOIN pg_attribute c ON c.attrelid = k.conrelid AND c.attnum = pair.child
      JOIN pg_attribute p ON p.attrelid = k.confrelid AND p.attnum = pair.parent
    ) m
    WHERE k.contype = 'f' AND k.conparentid = 0 AND k.confrelid = ANY (v_used) AND org.attnum <> ALL (k.conkey)
      AND (k.confrelid = 'public.core_organizations'::regclass OR EXISTS (
        SELECT 1 FROM pg_attribute a WHERE a.attrelid = k.confrelid AND a.attname = 'org_id' AND NOT a.attisdropped))
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s child JOIN %s parent ON %s WHERE parent.%I = $1 AND child.org_id IS DISTINCT FROM $1)',
      v_fk.child, v_fk.parent, v_fk.matched, v_fk.key) INTO v_found USING p_org_id;
    IF v_found THEN
      RAISE EXCEPTION 'core_purge_organization: a row of another organisation points at one of % (%)', v_fk.parent, v_fk.conname;
    END IF;
  END LOOP;

  -- What the triggers on these tables would tell the people who had a place in it.
  PERFORM public.core_live_person(p_org_id, 'workspaces', account_id) FROM public.core_account_members WHERE org_id = p_org_id;
  PERFORM public.core_live_person(p_org_id, 'invitations', invited_account_id, email) FROM public.core_users
    WHERE org_id = p_org_id AND status = 'invited';

  EXECUTE format('DROP SCHEMA IF EXISTS %I CASCADE', 'data_' || p_org_id);
  PERFORM set_config('session_replication_role', 'replica', true);

  FOR i IN 1 .. cardinality(v_tables) LOOP
    CONTINUE WHEN v_tables[i] <> ALL (v_used);
    EXECUTE format('DELETE FROM %s WHERE %s', v_tables[i], v_mine[i]) USING p_org_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_deleted := v_deleted + v_rows;
  END LOOP;

  -- Rows without org_id whose parent went, then those that hang on them, until none are left.
  v_gone := v_used;
  WHILE cardinality(v_gone) > 0 LOOP
    v_next := '{}';
    FOR v_fk IN
      SELECT k.conname, k.conrelid::regclass AS child, k.confdeltype IN ('n', 'd') AS stays, m.orphaned
      FROM pg_constraint k
      CROSS JOIN LATERAL (
        SELECT format('%s AND NOT EXISTS (SELECT 1 FROM %s parent WHERE %s)',
          string_agg(format('child.%I IS NOT NULL', c.attname), ' AND '), k.confrelid::regclass,
          string_agg(format('child.%I = parent.%I', c.attname, p.attname), ' AND ')) AS orphaned
        FROM unnest(k.conkey, k.confkey) AS pair (child, parent)
        JOIN pg_attribute c ON c.attrelid = k.conrelid AND c.attnum = pair.child
        JOIN pg_attribute p ON p.attrelid = k.confrelid AND p.attnum = pair.parent
      ) m
      WHERE k.contype = 'f' AND k.conparentid = 0 AND k.confrelid = ANY (v_gone) AND NOT EXISTS (
        SELECT 1 FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attname = 'org_id' AND NOT a.attisdropped)
    LOOP
      IF v_fk.stays THEN
        EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s child WHERE %s)', v_fk.child, v_fk.orphaned) INTO v_found;
        IF v_found THEN
          RAISE EXCEPTION 'core_purge_organization: % has no org_id and points at a deleted row (%)', v_fk.child, v_fk.conname;
        END IF;
        CONTINUE;
      END IF;
      EXECUTE format('DELETE FROM %s child WHERE %s', v_fk.child, v_fk.orphaned);
      GET DIAGNOSTICS v_rows = ROW_COUNT;
      v_deleted := v_deleted + v_rows;
      IF v_rows > 0 THEN v_next := v_next || v_fk.child; END IF;
    END LOOP;
    v_gone := v_next;
  END LOOP;

  PERFORM set_config('session_replication_role', v_role, true);

  FOR i IN 1 .. cardinality(v_tables) LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %s)', v_tables[i], v_mine[i]) INTO v_found USING p_org_id;
    IF v_found THEN
      RAISE EXCEPTION 'core_purge_organization: % still has rows of %', v_tables[i], p_org_id;
    END IF;
  END LOOP;

  -- Finished jobs carry what they were about; those running now go with the next call.
  IF to_regclass('core_queue.job') IS NOT NULL THEN
    DELETE FROM core_queue.job WHERE data->>'orgId' = p_org_id AND state <> 'active';
  END IF;
  RETURN v_deleted;
END $$;
