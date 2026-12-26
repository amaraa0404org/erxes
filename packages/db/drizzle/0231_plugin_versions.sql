CREATE TABLE "core_plugin_versions" (
	"plugin" text NOT NULL,
	"version" text NOT NULL,
	"manifest" jsonb NOT NULL,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_plugin_versions_pkey" PRIMARY KEY("plugin","version")
);
--> statement-breakpoint
ALTER TABLE "core_plugins" DROP CONSTRAINT "core_plugins_audience_check";--> statement-breakpoint
ALTER TABLE "core_plugin_audience" ADD COLUMN "version" text;--> statement-breakpoint
ALTER TABLE "core_plugin_installations" ADD COLUMN "version" text;--> statement-breakpoint
ALTER TABLE "core_plugin_installations" ADD COLUMN "granted_sites" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "core_plugins" ADD COLUMN "latest" text;--> statement-breakpoint
ALTER TABLE "core_plugin_versions" ADD CONSTRAINT "core_plugin_versions_plugin_fkey" FOREIGN KEY ("plugin") REFERENCES "public"."core_plugins"("name") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_plugins" ADD CONSTRAINT "core_plugins_audience_check" CHECK ("core_plugins"."audience" IN ('all', 'link', 'listed'));--> statement-breakpoint
-- What runs now, as versions: each plugin an extension keeps, and what its owners said yes to.
DO $versions$
DECLARE
  previous_role text := current_setting('role');
BEGIN
  INSERT INTO core_plugin_versions (plugin, version, manifest)
  SELECT name, manifest->>'version', manifest FROM core_plugins
  WHERE publisher IS NOT NULL AND manifest->>'version' IS NOT NULL;

  IF row_security_active('core_plugin_installations') AND pg_has_role(current_user, 'erxes_core_system', 'SET') THEN
    SET LOCAL ROLE erxes_core_system;
  END IF;

  IF row_security_active('core_plugin_installations') THEN
    RAISE EXCEPTION 'Migration 0231 needs access to all organisations. Run as a login that can SET ROLE erxes_core_system or bypass row level security.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  UPDATE core_plugin_installations i
  SET version = p.manifest->>'version',
    granted_sites = ARRAY(SELECT jsonb_array_elements_text(coalesce(p.manifest->'network', '[]'::jsonb)))
  FROM core_plugins p
  WHERE p.name = i.plugin AND p.publisher IS NOT NULL AND p.manifest IS NOT NULL;

  -- Other migrations share this transaction, possibly under an explicit SET ROLE.
  IF current_setting('role') <> previous_role THEN
    PERFORM set_config('role', previous_role, true);
  END IF;
END $versions$;
--> statement-breakpoint
-- As in 0223, but the job is as the version this organisation runs declares it. The function's owner
-- may not see that installation (forced row level security): then as any version in use does.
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
    retry_backoff, retry_delay_max, expire_seconds, deletion_seconds, dead_letter, heartbeat_seconds
  )
  SELECT q.name,
    jsonb_build_object('orgId', p_org_id, 'payload', jsonb_build_object(
      'plugin', p_plugin, 'name', p_name, 'payload', coalesce(p_payload, '{}'::jsonb))),
    p_org_id,
    concat_ws(':', p_plugin, p_org_id, p_name, coalesce(p_dedupe_key, gen_random_uuid()::text)),
    q.policy, s.start_after, s.start_after + make_interval(secs => q.retention_seconds),
    coalesce((v_job->'retry'->>'attempts')::int - 1, q.retry_limit),
    coalesce((v_job->'retry'->>'delay')::int, q.retry_delay),
    q.retry_backoff,
    coalesce((v_job->'retry'->>'maxDelay')::int, q.retry_delay_max),
    q.expire_seconds, q.deletion_seconds, q.dead_letter, q.heartbeat_seconds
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
