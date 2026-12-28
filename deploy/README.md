# Deploying erxes core

CI (`.github/workflows/ci.yml`) runs on every pull request and every push to `postgre`. The first three jobs run side by side:

| Job         | What it checks                                                                                                                                                                                                                                                                                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| static      | `vp run check`, `pnpm check:generated` (migrations, `routes.json`, the cn tables and package exports), applied migrations unchanged, the lint plugin tests, no critical advisories (`pnpm audit --prod`), that `docker-compose.yml` publishes no Postgres port to the host, then `pnpm build`                                                                                         |
| integration | every test on Postgres 18, split over two runners (API test files in parallel, each on its own database as a role without BYPASSRLS)                                                                                                                                                                                                                                                  |
| images      | builds `erxes-api` and `erxes-web` once, fails on HIGH or CRITICAL vulnerabilities that have a fix (Trivy) and are not in `.trivyignore`, starts two copies of this folder's stack, runs `smoke.sh` on one, `web-proxy-test.sh` on the web image and the daily flows (`e2e/`, Chromium with axe) on the other. Only branch runs write the layer cache; pull requests read `postgre`'s |
| Check       | passes only when every job above passed; the one to require in branch protection                                                                                                                                                                                                                                                                                                      |
| push        | on `postgre` only, after Check: pushes both images to GHCR and Docker Hub (`erxes/core-api`, `erxes/core-web`) as `sha-<12 chars>` and `postgre`                                                                                                                                                                                                                                      |

CodeQL (`codeql.yml`) scans weekly and on changes. `deploy.yml` deploys after a
green CI run on `postgre` (or by hand with an image tag) once the `production`
environment is configured. It is off until then.

## One server

```sh
cp deploy/.env.example deploy/.env   # passwords, APP_URL, image tags
deploy/make-secrets.sh               # signing key, JWT secret, encryption key
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d
deploy/smoke.sh http://localhost:8080   # on an empty install only (it runs setup)
```

- `migrate` runs `node dist/migrate.js` as the owner before the API starts,
  and grants `erxes_app` (the API's role, no BYPASSRLS) core's tables and the right to
  act as `erxes_core_system`, the BYPASSRLS role background jobs run as, and as
  `erxes_core_keyed`, the role an API key with row limits runs as.
- Put TLS in front of the `ui` container (port 8080); it serves the UI and
  forwards `/core` to the API. Let WebSockets through: live updates come over one, and without it
  browsers poll. It looks the API's address up
  every 10 s, so a recreated `api` container needs no `ui` restart. `CORE_API_URL` is
  scheme, host and port with no path; in Kubernetes the host is the full service name
  (`core-api.erxes.svc.cluster.local`), as nginx doesn't use resolv.conf's search domains.
- `compute` runs members' programs (`runCode`, MCP's `execute`) and reads the documents they
  attach. It is the API's image started as `node dist/compute.js`: give it no settings or
  secrets, and let only the API reach it, with no way out to the network or to Postgres. The
  API opens every connection (`COMPUTE_URL`). Compose cannot stop the runner from connecting to
  the API's port on the network they share; in Kubernetes a NetworkPolicy with no egress does. It needs 2.5 GB for its 12 jobs at once, which
  is what one API sends; with more API replicas raise `--max-jobs` and the memory together.
  While it is down programs and documents answer "try again", and nothing else stops.
- Plugin database roles: `docker compose … run --rm migrate node dist/plugin-role.js <plugin>`.
  It sets a new password and prints it once. When the logins and their passwords are made
  elsewhere (Ansible, a secret store), `node dist/plugin-role.js <plugin>... --keep-password`
  only grants, so a deploy can run it every time.
- Postgres is 18. Its image keeps data in `/var/lib/postgresql/18/docker` and the
  volume mounts at `/var/lib/postgresql`. A volume written by Postgres 16 does not
  start under 18: `pg_dumpall` it on 16 and restore into the new volume.
- Managed Postgres (Supabase, RDS): drop the `postgres` service and point
  `DATA_URL` / `DATA_MIGRATION_URL` at it, with `DATA_SSL=true` and its CA. The
  owner in `DATA_MIGRATION_URL` only migrates: the API doesn't start, and no script works, as a role that
  bypasses row level security. It must be able to create a BYPASSRLS role, and removing a workspace for good
  needs `GRANT SET ON PARAMETER session_replication_role TO <owner>` unless it is a superuser. Without a
  superuser, `pnpm db:migrate` can't mark `lower`, `LIKE` and `ILIKE` LEAKPROOF, so
  search, "contains" filters and email lookups read every row (the API warns at
  start): run `ALTER FUNCTION lower(text) LEAKPROOF` and the same for
  `textlike(text,text)` and `texticlike(text,text)` as a superuser where the host has one.
- Several organisations of one group on this server, each at its own address
  (`APP_URL=https://{subdomain}.example.com`): with `ORG_SWITCHER=true` a member's workspace menu
  lists the organisations where their email is an active member, and opens one without a
  second sign-in. Whoever adds or manages members decides their emails, so turn it on only
  when the organisations trust each other's. Before it is on, members can change their own
  email: check who shares one across organisations first.

## On Cloudflare Workers

Everything but Postgres can run on Workers: web, core, `compute` and the plugins.

- **Tunnel**: `wrangler tunnel create erxes`, and run `cloudflared` on Postgres's network. It
  needs no public hostname: only this account's Workers reach what the next step names.
- **Postgres**, which needs `ssl=on`. `--cert-verification-mode disabled` takes a self-signed
  certificate; in production give its CA instead. Put the id it prints in `apps/api/wrangler.jsonc`.
  ```sh
  wrangler vpc service create erxes-postgres --type tcp --tcp-port 5432 --app-protocol postgresql \
    --ipv4 <postgres> --tunnel-id <id>
  ```
- **Hyperdrive** lends requests their connections to Postgres. Create one for core and, with sign-in at
  its own address, one for that, and put each id in its `wrangler*.jsonc`; `worker:deploy` stops without
  one. The login must be the runtime role itself (`erxes_app`; for sign-in the role
  `pnpm db:sign-in-role` makes): Hyperdrive takes no other role after it logs in, and core refuses one
  that bypasses row level security. A saved answer could be old, so `--caching-disabled`.
  ```sh
  wrangler hyperdrive create erxes-core --service-id <postgres-service> --database erxes \
    --user erxes_app --password <password> --caching-disabled --origin-connection-limit 40
  ```
  Live updates and Discord hold no connection. An agent's conversation takes up to 4 of them while it is
  open, and none a minute after its last use. The doorbell connects to Postgres itself, through
  `POSTGRES`, for `LISTEN`: up to 7 connections. Deleting a workspace takes one more.
- **Files**: `wrangler r2 bucket create erxes-files`.
- **Email**: `wrangler email sending enable <domain>`, then in `apps/api/wrangler.jsonc` a
  `send_email` binding named `EMAIL`, `EMAIL_DRIVER=cloudflare` and an `EMAIL_FROM` on that domain.
  Workers can't reach Cloudflare's own SMTP server; another provider's `EMAIL_SMTP_URL` works.
- **What failed**: 5xx answers and jobs that gave up are counted in the Analytics Engine dataset
  `erxes_failures`: the organisation (`index1`), the procedure, route or queue (`blob1`) and the code
  (`blob2`). Turn Analytics Engine on once in the dashboard, or take the binding `FAILURES` out.
- **Core**: set `APP_URL` in `apps/api/wrangler.jsonc`, and `CORE_LOCATION` to the region nearest to
  Postgres, where agents run. Smart Placement moves requests there by itself. Run
  `pnpm db:migrate` from a computer that
  reaches Postgres, then `pnpm --filter @erxes/api worker:deploy --secrets-file <file>`. The file
  holds `DATA_URL` (as `erxes_app`, any host name), `CORE_JWT_SECRET`, `CORE_ENCRYPTION_KEY`,
  `CORE_SIGNING_KEY` and `CORE_PLUGIN_KEYS`. It deploys `compute` first. Finish the first-run setup
  before web gets a public address: until then anyone can.
- **Doorbell**: claims core's jobs and has core's Worker run them; without it no job runs. Put the id of
  the Postgres service in `apps/api/wrangler.doorbell.jsonc`, and core's `CORE_LOCATION`: jobs run
  where it does. After core, `pnpm --filter @erxes/api worker:deploy:doorbell --secrets-file <file>`. The
  file holds only `DATA_URL`, as core's. It ends well once jobs are claimed, and else puts the version
  before back.
- **Live updates**: `erxes-live` holds browsers' WebSockets. Put core's `CORE_LOCATION` in
  `apps/api/wrangler.live.jsonc`, and after the doorbell run
  `pnpm --filter @erxes/api worker:deploy:live`. It needs no secrets. Core and the doorbell are bound to
  it and it to them, so the first `worker:deploy` puts an empty one there (`wrangler.live-first.jsonc`),
  and an empty doorbell (`wrangler.doorbell-first.jsonc`); until the last step browsers poll every 30
  seconds.
- **Discord**: `erxes-discord` keeps the bots' connections. Put core's `CORE_LOCATION` in
  `apps/api/wrangler.discord.jsonc`, and after core run
  `pnpm --filter @erxes/api worker:deploy:discord`. It needs no secrets: core hands it the bots' tokens.
  It connects a bot within a minute of the first automation or chat bridge that listens on it, and
  sleeps while none does. Without this Worker nothing is heard from Discord; sending still works.
- **Web**: `wrangler r2 bucket create erxes-web-builds`, then
  `wrangler r2 bucket lifecycle add erxes-web-builds old-builds --expire-days 30`: tabs that stay open
  through a deploy get their build's scripts from it, for that long. Then
  `pnpm --filter @erxes/web worker:deploy`. It serves the UI and hands `/core` to core, in
  place of the `ui` container. With plugins whose screens are frames, put the address they come from in
  its secret `PLUGIN_FRAMES` (`wrangler secret put`): pages then frame only that and video players.
- **Sign-in at its own address** (optional, [what it does](../docs/personal-accounts.md)): make its role
  with `pnpm db:sign-in-role <role>`, and set the addresses in `apps/api/wrangler.sign-in.jsonc`. Deploy
  with `pnpm --filter @erxes/api worker:deploy:sign-in --secrets-file <file>`: `DATA_URL` as that role,
  core's own `CORE_ENCRYPTION_KEY`, a `CORE_JWT_SECRET` and `CORE_SIGNING_KEY` of its own, and
  `SIGN_IN_APPS` for other sites. It checks the file first, each site's key too, and changes nothing
  when one is wrong. Then `wrangler secret put SIGN_IN_URL --name erxes-core` turns it
  on, and `wrangler secret delete` off.
- **Workspaces had addresses of their own before**: [Moving to a new address](../docs/moving-address.md).
- **Plugins**: each plugin's `README.md`. Each has a Hyperdrive of its own, with the plugin's role
  and `--caching-disabled`.
- Starting a plugin takes more than the 10 ms of CPU the free Workers plan gives a request.
- **Again**: deploy at any time. The new version answers requests at once, and runs each conversation that
  isn't open. An agent at work finishes on the version before, for up to two hours. Live updates and
  Discord go on. The doorbell has jobs run by the new version at once and works its queues within half a minute:
  deploy it again only when `apps/api/src/worker/doorbell`, `src/modules/jobs/queues.ts` or
  `src/modules/live` changed. Jobs that run while it is deployed are tried again once their queue's time
  is over, and browsers refetch once it is back. Deploy `erxes-live` again when `apps/api/src/worker/live`
  or `src/modules/live` changed: every browser then connects anew, within 3 seconds. Deploy
  `erxes-discord` again when `apps/api/src/worker/discord` or `discordSessions.ts` changed: what is said
  in Discord during those seconds is not heard. A migration must suit the running code too: it is applied before the deploy.
- **A core that can't answer** undoes itself: `worker:deploy` waits until `/core/health` at web's address
  says `running` for the new version: it loaded and reached Postgres. After a minute it puts core and
  `compute` back, says why and fails; people get errors until then. When somebody else has deployed
  since, it leaves theirs alone. `--only-core` leaves `compute` as it is.
- **Going back** later: `wrangler rollback <version>` in `apps/api`, to one since agents have objects of
  their own (`v2` in `wrangler.jsonc`'s `migrations`). Cloudflare puts none back from before that: deploy
  the older code again, with `v2`, the binding `AGENT` and the export `Agent` left in, and delete
  `erxes-discord` so that no bot is connected twice. Such a core works again within three minutes.
  One from before the doorbell runs the jobs itself, and the doorbell then claims none. With one from
  before `erxes-live` browsers of today's web poll: put web back too, and they have live updates again.
  The sign-in server can't go
  back to a version that ran in a Durable Object: deploy that code again instead.
- **Watch `/core/health`**: it answers 503 when requests can't reach Postgres. An agent that
  can't start shows in the log (`a core could not start`), not here. The doorbell's own `/health`, on
  the address `worker:deploy:doorbell` prints, answers 503 while no jobs are claimed, and
  `erxes-discord`'s while core doesn't say who listens.
- **Logs**: read the stored ones (Observability in Cloudflare's dashboard). `wrangler tail` and the
  dashboard's live view count as a code update, once when they start and once when they stop: two hours
  after each, the agents that ran then start anew, and go on where they were. `worker:deploy` listens only when the new
  version hasn't answered within 20 seconds.

## Updating

Pin `API_IMAGE` and `WEB_IMAGE` in `deploy/.env` to a `sha-<commit>` tag; `postgre`
moves with every push. Then:

```sh
C="docker compose -f deploy/docker-compose.yml --env-file deploy/.env"
$C exec -T postgres pg_dump -U erxes -Fc erxes > erxes-$(date +%F-%H%M).dump
$C pull
$C run --rm migrate      # prints "applied: …" or "up to date"
$C up -d compute api ui
```

- `migrate` applies everything in one transaction under an advisory lock, so a second
  copy waits, and a failed migration changes nothing. It works through PgBouncer or
  Supavisor in transaction mode.
- Run `node dist/plugin-role.js <plugin>... --keep-password` and each plugin's own
  migration on every deploy, before you restart the plugins.
- Leave `DATA_MIGRATE_ON_START` off in production. Several API replicas would each
  try to migrate, and a separate job shows its result in one place.
- Rolling back means the previous image tag. Migrations have no down step, so
  restore the dump when a release must be undone past a schema change. An image from before
  the compute runner has no `dist/compute.js`: start it with `up -d --scale compute=0`, and
  that API runs programs in its own threads again.
- In Kubernetes, `migrate` is a Job (or a Helm pre-upgrade hook) that runs before
  the `api` Deployment rolls.

## Writing migrations for a live database

Old API containers keep serving while the new schema applies.

- Expand, then contract: add the new column and write both, stop reading the old one
  in the next release, drop it in the one after.
- Never edit an applied migration; add a new one (CI fails on a changed one).
- On a large table, build an index with `CREATE INDEX CONCURRENTLY` by hand before the
  deploy, under the migration's name and definition, and write the migration with
  `CREATE INDEX IF NOT EXISTS`. It can't run inside the migration transaction. A failed
  concurrent build leaves the index `INVALID` in `\d <table>`: drop it and build it
  again before the deploy, or the migration keeps it. Add `NOT NULL` as a
  `CHECK … NOT VALID` constraint, then `VALIDATE` it in the next migration.
- Backfill in batches of a few thousand rows, not one `UPDATE` over the table.
- Start a migration that takes strong locks with `SET LOCAL lock_timeout = '5s'`, so
  it fails fast instead of making every request wait behind it.

## Postgres settings

`docker-compose.yml` sizes the bundled Postgres for 4 GB of RAM and an SSD. Each
request already turns JIT off for its transaction. On a larger host or a managed
database, start from these (8 GB RAM, 4 vCPU, SSD) and scale them:

```conf
shared_buffers = 2GB                  # about 25% of RAM
effective_cache_size = 6GB            # about 75% of RAM
work_mem = 16MB
maintenance_work_mem = 512MB
random_page_cost = 1.1
effective_io_concurrency = 200
max_wal_size = 4GB
checkpoint_completion_target = 0.9
wal_compression = zstd
max_parallel_workers_per_gather = 2
autovacuum_vacuum_scale_factor = 0.05 # jobs, events, audit and notifications churn
autovacuum_analyze_scale_factor = 0.02
autovacuum_vacuum_cost_limit = 2000
idle_in_transaction_session_timeout = '60s'
shared_preload_libraries = 'pg_stat_statements'
log_min_duration_statement = '500ms'
log_lock_waits = on
track_io_timing = on
```

Connections: each API process opens up to `DATA_POOL_MAX` (10), and each plugin has
its own pool. Keep the sum across replicas under about 80% of `max_connections`.
With more than a few replicas, put PgBouncer in transaction mode in front of
`DATA_URL`; `DATA_LISTEN_URL` (live updates) and `DATA_MIGRATION_URL` need a direct or
session-mode connection. `DATA_STATEMENT_TIMEOUT_MS` (15 s) caps each statement.

Once a week, list the slowest queries in `pg_stat_statements` by `total_exec_time`.
A list that is slow under row level security usually needs an index that starts
with `org_id`.

## One organisation or many

|            | Many organisations                                                    | One organisation                                                   |
| ---------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Database   | Managed Postgres 18 or Patroni: a primary, one standby, PgBouncer     | The bundled `postgres` service, or the customer's own              |
| Tenancy    | One database for all, split by row level security; `CORE_MULTI_ORG`   | The setup screen makes it                                          |
| Backups    | Point-in-time recovery (WAL archive, 7–30 days); restore one monthly  | A nightly `pg_dump -Fc` copied off the host, plus volume snapshots |
| Updates    | CI, staging restored from production, migrate Job, rolling deploy     | Pinned tags and the steps under Updating                           |
| Monitoring | `postgres_exporter`: connections, replication lag, bloat, disk        | Slow-query log and a disk-full alert                               |
| Major PG   | `pg_upgrade --link` on a replica, or logical replication, then switch | `pg_dumpall`, then restore into a new volume                       |

## Automatic deploys

In the repository's `production` environment set the variables
`DEPLOY_ENABLED=true`, `DEPLOY_URL` and `DEPLOY_PATH`, and the secrets
`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` and `DEPLOY_KNOWN_HOSTS`. Add
required reviewers to make each deploy wait for approval. The server keeps
its own `deploy/.env` and `deploy/secrets`.
