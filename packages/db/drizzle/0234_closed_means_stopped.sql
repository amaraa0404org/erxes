ALTER TABLE "core_entitlements" ADD COLUMN "closed_reason" text;
--> statement-breakpoint
-- A closed organisation: `org_status` is not `active` (deleting one closes it too). Everything here
-- and in core asks the same question of the same column.
--
-- These functions enter the organisation themselves, as their owner obeys row level security too:
-- `SET app.org_id` on a function gives the caller's setting back when it returns.

-- `open`, `paused` or `deleted`; NULL when there is no such organisation.
CREATE FUNCTION core_workspace_standing(p_org_id text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET app.org_id = '' AS $$
BEGIN
  PERFORM set_config('app.org_id', p_org_id, true);
  RETURN (
    SELECT CASE
        WHEN coalesce(e.org_status, 'active') = 'active' THEN 'open'
        WHEN o.deleted_at IS NOT NULL THEN 'deleted'
        ELSE 'paused'
      END
    FROM public.core_organizations o LEFT JOIN public.core_entitlements e ON e.org_id = o.id
    WHERE o.id = p_org_id
  );
END $$;
--> statement-breakpoint
CREATE FUNCTION core_workspace_open(p_org_id text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(public.core_workspace_standing(p_org_id) = 'open', false)
$$;
--> statement-breakpoint
-- What a plugin asks before it answers a visitor of one of its organisations.
REVOKE ALL ON FUNCTION core_workspace_standing(text), core_workspace_open(text) FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE
  r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname ~ '^erxes_plugin_[a-z]' LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION core_workspace_standing(text), core_workspace_open(text) TO %I', r);
  END LOOP;
END $$;
--> statement-breakpoint
-- Until when pg-boss keeps a held job: it deletes a waiting one after `keep_until`.
CREATE FUNCTION core_held_until() RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$ SELECT now() + interval '100 years' $$;
--> statement-breakpoint
-- The queues whose jobs run in a closed organisation too. Each says why in its definition
-- (`whileClosed`, modules/jobs/jobs.ts), and `heldJobs.test.ts` compares the two.
CREATE FUNCTION core_runs_while_closed(p_queue text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT regexp_replace(p_queue, '\.dead$', '') IN ('ebarimt.sync', 'email.account', 'payment.check', 'saas.workspace.delete')
$$;
--> statement-breakpoint
-- Holds the jobs of a closed organisation, whoever adds or starts them. A held job is `blocked`,
-- which pg-boss's fetch and its index leave out, so it costs the others nothing. Runs when a job is
-- added (a failed attempt is added again) and when one is to start or to be retried.
CREATE FUNCTION core_hold_job() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp SET app.org_id = '' AS $$
DECLARE
  v_org text := NEW.data->>'orgId';
BEGIN
  IF v_org IS NULL OR public.core_runs_while_closed(NEW.name) THEN RETURN NEW; END IF;

  PERFORM set_config('app.org_id', v_org, true);
  IF NOT EXISTS (SELECT 1 FROM public.core_entitlements WHERE org_id = v_org AND org_status <> 'active') THEN
    RETURN NEW;
  END IF;
  -- One that is being opened now lets go of what it finds: wait for it, so no job stays behind.
  PERFORM 1 FROM public.core_entitlements WHERE org_id = v_org AND org_status <> 'active' FOR SHARE;
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF NEW.state = 'active' THEN
    -- It doesn't start: the server that asked for it never sees it, and no attempt is used.
    UPDATE core_queue.job SET blocked = true, keep_until = public.core_held_until()
    WHERE name = OLD.name AND id = OLD.id;
    RETURN NULL;
  END IF;

  NEW.blocked := true;
  NEW.keep_until := public.core_held_until();
  -- The attempt that failed while it was closed doesn't count: pg-boss counts from `started_on`.
  NEW.started_on := NULL;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Puts the triggers on pg-boss's job table. `runMigrations` calls it each time, as a new version of
-- pg-boss may build that table anew.
CREATE FUNCTION core_guard_queue() RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'core_queue.job'::regclass AND tgname = 'core_hold_added') THEN
    CREATE TRIGGER core_hold_added BEFORE INSERT ON core_queue.job
      FOR EACH ROW WHEN (NEW.state < 'active') EXECUTE FUNCTION public.core_hold_job();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'core_queue.job'::regclass AND tgname = 'core_hold_started') THEN
    CREATE TRIGGER core_hold_started BEFORE UPDATE OF state ON core_queue.job
      FOR EACH ROW WHEN (NEW.state <= 'active' AND NEW.state <> OLD.state) EXECUTE FUNCTION public.core_hold_job();
  END IF;
END $$;
--> statement-breakpoint
SELECT core_guard_queue();
--> statement-breakpoint
-- Closing holds what waits; opening lets it go: each job once, where it stopped. One that is more
-- than 24 hours past its time carries `late`, the time it was due: messages to people end as missed.
CREATE FUNCTION core_standing_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_was text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.org_status ELSE 'active' END;
  v_queue text;
BEGIN
  IF NEW.org_status = v_was THEN RETURN NULL; END IF;

  IF NEW.org_status = 'active' THEN
    FOR v_queue IN
      WITH freed AS (
        UPDATE core_queue.job j
        SET blocked = false,
          keep_until = greatest(j.start_after, now()) + make_interval(secs => q.retention_seconds),
          data = CASE WHEN j.start_after < now() - interval '24 hours'
            THEN jsonb_build_object('late', j.start_after) || j.data ELSE j.data END
        FROM core_queue.queue q
        WHERE q.name = j.name AND j.state < 'active' AND j.blocked AND j.pending_dependencies = 0
          AND j.data->>'orgId' = NEW.org_id
        RETURNING j.name
      )
      SELECT DISTINCT name FROM freed
    LOOP
      -- Wakes the workers, as send() does: pg-boss's channel for this schema.
      PERFORM pg_notify('pgboss_' || left(encode(sha224('core_queue'::bytea), 'hex'), 24), v_queue);
    END LOOP;
  ELSIF v_was = 'active' THEN
    -- One that a server is taking right now is skipped: it runs, or `core_hold_job` holds it.
    UPDATE core_queue.job j SET blocked = true, keep_until = public.core_held_until()
    FROM (
      SELECT name, id FROM core_queue.job
      WHERE state < 'active' AND NOT blocked AND data->>'orgId' = NEW.org_id AND NOT public.core_runs_while_closed(name)
      FOR UPDATE SKIP LOCKED
    ) waiting
    WHERE j.name = waiting.name AND j.id = waiting.id;
  END IF;

  -- Every server ends, or starts, what it runs for it.
  PERFORM pg_notify('core_live', json_build_object('o', NEW.org_id, 'k', 'standing')::text);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER core_standing_changed AFTER INSERT OR UPDATE OF org_status ON core_entitlements
  FOR EACH ROW EXECUTE FUNCTION core_standing_changed();
--> statement-breakpoint
-- As before (0223), and an event published with `app.late_since` set was due then: its jobs are as
-- late (`polls.ts`).
CREATE OR REPLACE FUNCTION core_event_jobs() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_late jsonb := jsonb_strip_nulls(jsonb_build_object('late', nullif(current_setting('app.late_since', true), '')));
BEGIN
  INSERT INTO core_queue.job (
    name, data, group_id, singleton_key, policy, retry_limit, retry_delay, retry_backoff, retry_delay_max,
    expire_seconds, deletion_seconds, keep_until, dead_letter, heartbeat_seconds
  )
  SELECT q.name, jsonb_build_object('orgId', e.org_id, 'payload', jsonb_build_object('eventId', e.id)) || v_late,
    e.org_id, e.id, q.policy, q.retry_limit, q.retry_delay, q.retry_backoff, q.retry_delay_max,
    q.expire_seconds, q.deletion_seconds, now() + make_interval(secs => q.retention_seconds),
    q.dead_letter, q.heartbeat_seconds
  FROM inserted e
  CROSS JOIN core_queue.queue q
  WHERE q.name LIKE 'event.%'
  ON CONFLICT DO NOTHING;

  -- Wakes the workers, as send() does: pg-boss's channel for this schema.
  PERFORM pg_notify('pgboss_' || left(encode(sha224('core_queue'::bytea), 'hex'), 24), q.name)
  FROM core_queue.queue q
  WHERE q.name LIKE 'event.%' AND q.notify;

  RETURN NULL;
END $$;
--> statement-breakpoint
-- Those closed already: what waits there is held from now on.
UPDATE core_queue.job j SET blocked = true, keep_until = public.core_held_until()
FROM core_entitlements e
WHERE e.org_status <> 'active' AND j.data->>'orgId' = e.org_id
  AND j.state < 'active' AND NOT j.blocked AND NOT core_runs_while_closed(j.name);
--> statement-breakpoint
REVOKE ALL ON FUNCTION core_held_until(), core_runs_while_closed(text), core_hold_job(), core_guard_queue(), core_standing_changed() FROM PUBLIC;
