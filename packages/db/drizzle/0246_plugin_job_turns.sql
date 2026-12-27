-- A plugin's jobs are one group (pg-boss's `group_id`), so one that hangs leaves workers free for
-- the other plugins, and within it organisations take turns: each job an organisation has due in the
-- hour before puts its next one lower, down to -100, so one that queues thousands goes after the
-- others' few. Otherwise as in 0231. A database reaches this from either 0231 or 0245, whichever it
-- ran last.
CREATE OR REPLACE FUNCTION core_plugin_job(
  p_plugin text,
  p_org_id text,
  p_name text,
  p_payload jsonb,
  p_run_at timestamptz,
  p_dedupe_key text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_job jsonb;
  v_id uuid;
BEGIN
  SELECT j INTO v_job
  FROM (
    SELECT v.manifest, i.plugin IS NOT NULL AS here
    FROM public.core_plugin_versions v
    LEFT JOIN public.core_plugin_installations i
      ON i.plugin = v.plugin AND i.version = v.version AND i.org_id = p_org_id
    WHERE v.plugin = p_plugin
    UNION ALL
    SELECT p.manifest, false FROM public.core_plugins p WHERE p.name = p_plugin
  ) AS declared
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(declared.manifest->'jobs', '[]'::jsonb)) AS j
  WHERE j->>'name' = p_name
  ORDER BY declared.here DESC
  LIMIT 1;
  IF v_job IS NULL THEN
    RAISE EXCEPTION 'core_enqueue_job: % declares no job "%" in its manifest', p_plugin, p_name;
  END IF;
  INSERT INTO core_queue.job (
    name, data, group_id, singleton_key, policy, start_after, keep_until, retry_limit, retry_delay,
    retry_backoff, retry_delay_max, expire_seconds, deletion_seconds, dead_letter, heartbeat_seconds,
    priority
  )
  SELECT q.name,
    jsonb_build_object('orgId', p_org_id, 'payload', jsonb_build_object(
      'plugin', p_plugin, 'name', p_name, 'payload', coalesce(p_payload, '{}'::jsonb))),
    p_plugin,
    concat_ws(':', p_plugin, p_org_id, p_name, coalesce(p_dedupe_key, gen_random_uuid()::text)),
    q.policy, s.start_after, s.start_after + make_interval(secs => q.retention_seconds),
    coalesce((v_job->'retry'->>'attempts')::int - 1, q.retry_limit),
    coalesce((v_job->'retry'->>'delay')::int, q.retry_delay),
    q.retry_backoff,
    coalesce((v_job->'retry'->>'maxDelay')::int, q.retry_delay_max),
    q.expire_seconds, q.deletion_seconds, q.dead_letter, q.heartbeat_seconds,
    -(
      SELECT count(*)::int FROM (
        SELECT FROM core_queue.job waiting
        WHERE waiting.name = 'plugin.job' AND waiting.state < 'active' AND waiting.group_id = p_plugin
          AND waiting.data->>'orgId' = p_org_id
          AND waiting.start_after BETWEEN s.start_after - interval '1 hour' AND s.start_after
        LIMIT 100
      ) ahead
    )
  FROM core_queue.queue q
  CROSS JOIN (SELECT greatest(coalesce(p_run_at, now()), now()) AS start_after) s
  WHERE q.name = 'plugin.job'
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;
  -- Wakes the workers, as send() does: pg-boss's channel for this schema.
  IF v_id IS NOT NULL THEN
    PERFORM pg_notify('pgboss_' || left(encode(sha224('core_queue'::bytea), 'hex'), 24), 'plugin.job');
  END IF;
  RETURN v_id;
END $$;
--> statement-breakpoint
-- As in 0234, and the index that finds an organisation's waiting jobs.
CREATE OR REPLACE FUNCTION core_guard_queue() RETURNS void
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
  CREATE INDEX IF NOT EXISTS core_plugin_job_turns ON core_queue.job (group_id, (data->>'orgId'), start_after)
    WHERE name = 'plugin.job' AND state < 'active';
END $$;
--> statement-breakpoint
SELECT core_guard_queue();
--> statement-breakpoint
-- Those that wait already join their plugin's group.
UPDATE core_queue.job SET group_id = data->'payload'->>'plugin'
WHERE name = 'plugin.job' AND state < 'active' AND group_id IS DISTINCT FROM data->'payload'->>'plugin';
