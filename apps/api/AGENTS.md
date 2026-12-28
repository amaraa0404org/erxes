# api

The `/core/v1` server: Express with oRPC's OpenAPI handler (plain REST and JSON), bundled by tsdown as ESM.

A request goes contract procedure → its policy in `ACCESS` (`src/http/policies.ts`) → handler in
`src/modules/<feature>/<feature>.router.ts` → service → row → the procedure's output schema, which
picks the fields and turns Dates into ISO strings. Copy `modules/tags` for a new feature.
`<feature>.http.ts` is only for Express routes the contract can't describe: byte and event streams,
OAuth's token and revoke endpoints, and callbacks from outside services (payments,
automation webhooks). Code that only one deployment needs is an extension (`src/extensions`,
`docs/extensions.md`), never a flag in core.

## Rules

- Services take their input and nothing about who calls. `authenticate` (`src/http/auth.ts`) puts
  the `Caller` (a member, plugin, customer or `system`) and the organisation in the request's scope;
  a service that needs it calls `caller()` or `caller('user')` from `@erxes/core-db`, as it calls
  `db()`. Core acting on its own inside someone's request (a notice to the member, an alert to the
  owners) runs that part in `runAs(system('why'), fn)`; a job acting for a member (an import, an
  automation) runs in `runAs(member, fn)`, with the member from `memberOf`.
- Handlers are built from `src/orpc.ts`: `scoped` runs the handler inside `withOrg` for the
  caller's organisation, `unscoped` opens no transaction (public and customer procedures, and those
  that call out; their services open a short `withOrg(requestOrgId(), ...)`).
- Every procedure has a policy in `ACCESS`: `PUBLIC`, `MEMBER` (any member), `needs('<permission>')`
  (the member's role holds it), `CUSTOMER`, or `{ plugin: '<scope>' }` (`manifest` for the plugin's
  token without an organisation, `installed` for any token of an organisation that has the plugin).
  A procedure without an entry doesn't compile. That is the procedure's permission check: a service
  checks only a rule that depends on the record (an author's own note, a shared view), in a named
  helper built on `can()` or `callerCan()` (`erxes/no-service-permission`).
- No network call inside a transaction: a slow remote would hold it and its row locks.
  `postOutbound` (`src/lib/outbound.ts`) throws inside a tenant scope. A member procedure that
  calls out is `unscoped`, reads in a short `withOrg` and calls out after it (see
  `testStream`); a job reads, calls out, then writes in a second scope (`streamDelivery.ts`).
- A request or job is one transaction, its `withOrg` or `withSystem` scope, so services never open
  another (lint bans `.transaction`). When you catch an error and go on (a unique violation you
  answer with the existing record, an import row or recycle-bin item that fails alone), run the
  part that may fail in `savepoint(fn)` from `@erxes/core-db`.
- Row level security keeps every query to the scope's organisation, so no query filters on
  `orgId` and no insert in `withOrg` sets it (`orgIdColumn()` fills it). `erxes/no-org-filter`
  fails the filter. A `withSystem` job that needs one organisation's rows runs that part in
  `withOrg(orgId, ...)`, which narrows the system scope until it returns. Only inserts under
  `withSystem` (setup, plugin installs, audit, jobs, notifications) name `orgId`.
- A statement that can't be undone and has no id of its own names its organisation all the same,
  through `core_organizations`: `where(eq(organizations.id, orgId))`, another table joined to it
  (`src/modules/organizations/deletion.ts`). Core's code runs as the runtime role, scripts too.
- A person's own data (`docs/personal-accounts.md`) is read and written inside `withAccount`.
  Use `personOf(context)` from `src/modules/personal/session.ts` for personal routes.
  The server resolves the account from the browser's session cookie. Core never reads an account id from input, the selected organisation, an email, a
  key, an agent or a plugin.
- A write and its audit entry share that transaction: `audited(run, entry)` in the router, or
  `recordAudit(tx, entry)` in the service. Core events go out in it too, with
  `publishCoreEvents(tx, ...)`. Both record the scope's caller.
- Services return rows, Dates and all. oRPC runs every answer through the output schema, which
  drops unpicked columns and encodes dates with `isoDate`, so there is no hand mapper and no
  `.toISOString()` for a response. A value the row lacks comes from the query:
  `select({ ...getTableColumns(table), actorName: ... })`, with a joined row nested as an object
  (`note: { body: notes.body, ... }`), so no `to…Dto` mapper reshapes rows (`erxes/no-dto-mapper`).
  `.set()` and `.values()` skip undefined keys, so pass the input on (`erxes/no-undefined-spread`).
  A body sent outside oRPC (webhooks, plugin deliveries, event payloads, automation context) goes
  through the contract schema's `.parse(...)`.
- Errors are `fail(code, message, data?)` from `~/http/errors`, the only place an `ORPCError` is
  made. Each code has its status and `data` schema in `ERRORS` (`packages/contract/src/errors.ts`),
  and each contract module lists the codes its procedures answer with in `oc.errors({...})`, so
  clients get them typed through `isDefinedError`. The tests fail a 4xx a procedure doesn't declare.
  Unique and foreign key violations need no catch: `fromDatabase` maps them by constraint name to
  `TAKEN` and `INVALID_REFERENCE` (add the constraint to `CONSTRAINTS`). Express routes outside
  oRPC (`*.http.ts`, rate limits) throw `fail()` too, and `answerError` sends the same body, so no
  handler writes an error JSON by hand. Clients branch on `code`, so a new failure gets a new code
  and old codes keep their meaning.
- Lists of records that grow with use page with `keysetPage` (`cursorPageOf`; newest first, the
  cursor is a record id); small config lists use `wholeList` (`listOf`), which throws past
  `LIST_MAX` rather than cut the list. A growing list the UI reads in one go (a company's people)
  returns a window, its first N in the list's order, with `.max(N)` in the contract and N in the summary.
  `setup.test.ts` fails a list with neither paging nor a max.
- No query per item in a loop (`no-await-in-loop`): batch with `inArray` or a set-based update.
  Loops that are sequential on purpose go through `inOrder` or `repeatWhile` (`src/lib/sequence.ts`).
- Tokens core signs get their own JOSE `typ` (`signJwt`); `verifyJwt` checks it and parses the claims.
- Settings are read only in `src/env.ts`, which checks the environment, and shaped in
  `src/config.ts`, which the code imports. Secrets also read `<NAME>_FILE`.
- `src/lib/crypto.ts` is the only file that imports `node:crypto`: `safeEqual`, `sha256`,
  `hmacSha256`, `randomToken`, password hashing and the cipher. Add a missing helper there.
- A password, token or key core reads back lives only in the vault, `core_secrets`
  (`src/modules/secrets/vault.ts`): `saveSecret(tx, value, id?)` seals it and gives its id (the
  same id when it replaces), which the feature's row keeps in a `…SecretId` column with a
  foreign key to `core_secrets` and a `core_drop_secrets` trigger, so the secret goes when the
  row does. A value used inside the scope is read with `readSecret(tx, id)`; a row that leaves
  the scope joins `secrets` and is opened later with `openSecret(row.secret)`. Only the vault
  imports `encrypt` and `decrypt` (lint), and `pnpm check:rls` fails a secret column without its
  trigger (`tools/check-secrets.sql`). Plugins keep theirs through `secrets.save`,
  `secrets.read`, `secrets.replace` and `secrets.remove` (scope `secrets:write`), each plugin
  its own. `CORE_ENCRYPTION_KEY` seals them; a key in `CORE_ENCRYPTION_KEYS_RETIRED` still
  opens, and `secrets.reseal` moves every secret to the current key each hour.
  `src/lib/coreKey.ts` derives the keys that sign links, from the same setting: a link that is kept
  somewhere (an email, another service) is signed and checked with `coreSigner`, so retired keys count.
- A browser holds one session per workspace beside the person's account (`src/http/memberCookies.ts`).
  A call takes the one of the workspace it names, else of the page it comes from (`orgOfCall`);
  `sessionClaims` and `memberSessions` (`src/http/auth.ts`) read them outside `authenticate`.
- Code a member's input drives for long or into much memory (their programs, document parsers)
  runs in a worker: add it to `WORKERS` (`src/compute/workers.ts`) and to `tsdown.config.ts`, and
  call it with `runWorker` (`src/lib/runWorker.ts`) behind a `workerGate`. With `COMPUTE_URL` set it
  runs in the compute runner, which has no settings, secrets, database or network: the job brings
  its data, and what the worker asks for comes back as a message that core answers and checks as
  the caller. Nothing in `src/compute` imports `~/config`. Messages from a worker are outside
  input, plain JSON, and are parsed with zod.
- Log through pino, `log.info({ fileId }, 'file removed')`, errors under `err`: `context.log` in
  procedures, `req.log` in Express routes, `logger.child({ component })` in background work, and
  `traced('name', run)` around a job. Thrown 4xx `fail()` errors are answers, logged at info. A new
  secret field name goes in `LOG_REDACT` (`packages/plugin-sdk/src/logger.ts`), which plugins'
  loggers use too. What an error says is stored or sent on only through `withoutValues` (there too):
  a failed statement's message holds what people typed.

## On Cloudflare Workers

`src/main.ts` starts core in Node, `src/worker/index.ts` on Workers; both run the same app.

- There a plain Worker answers requests: `src/worker/index.ts` hands each to the Express app
  (`serveApp`, `src/worker/serveApp.ts`). The sign-in server is one too (`src/worker/signIn`), with no
  Durable Object and only its own modules.
- Nothing a request opened outlives it: a socket, a timer or a promise another request waits for
  hangs. Each request has database connections of its own (`perRequest`, `@erxes/core-db`), through
  Hyperdrive. A module keeps finished values only, with `keptFor` (`src/lib/kept.ts`); lint fails a
  kept promise or pool (`core/no-kept-promise`, `core/no-module-pool`). Work a request begins and
  doesn't wait for goes to `afterAnswer` (`src/lib/afterAnswer.ts`): it has 30 seconds, on the
  request's connections.
- Each conversation of an agent runs in a Durable Object of its own (`Agent`, `src/worker/agents`),
  named `<org>:<storage key>`. Requests, jobs and other agents reach it through `agentAway`
  (`src/modules/agents/agentHost.ts`), null where the caller runs the conversation itself, as in Node.
  Several objects may share a process: what one has open is in its `objectHost`, its up to 4
  connections in `ownConnections` (`@erxes/core-db`), never in a module.
- An agent's object keeps itself running with an alarm every half minute while its conversation is open.
  A minute after the last use it closes: no connection, no alarm but the one a sleeping task needs.
  After a crash or a deploy in the middle of an answer the next alarm, message, `watch` or
  `agents.recover` opens it again, and it goes on from what is in Postgres. It takes the lease of its own
  last copy at once; any other holder's it waits for.
- An agent never listens to Postgres. It tells the doorbell while it is open (`registration.ts`), which
  passes on `agent-evict`, `standing` and `resync`. No agent waits for that. `stopAgent` and
  `removeAgent` call the object itself, which does nothing when it isn't open.
- A `watch` is a request like any: core checks who asks, gives its connections back, and reads the
  conversation's changes from its object, one JSON line each (`watchLines.ts`).
- Discord's connections are in `erxes-discord` (`src/worker/discord`), a small Worker with one Durable
  Object and no database. Core's `DiscordBridge` (`src/worker/index.ts`) says which bots something
  listens on and takes what they hear. The sessions are Node's own (`discordSessions.ts`). With no bot it
  sleeps, and cron asks every minute.
- The doorbell (`src/worker/doorbell`), a small Worker with one Durable Object, claims jobs and runs
  the schedules, and hands each job to core's `JobWorker` (`src/worker/index.ts`, a plain Worker's
  entrypoint). It asks core for the queues, so a new job needs no deploy of it. It imports nothing
  of core's but `src/modules/jobs/queues.ts` and small files of `@erxes/core-db`, which import no
  settings, logger or database client. A Worker that dies in a job, or throws, fails that attempt at once.
- A job on Workers can keep nothing open, as a request: no agent, stream or timer outlives it.
  `recoverAgents` only wakes the objects of the conversations it finds.
- A job on Workers has a request's connections and CPU time (30 s). One that can grow does a bounded
  part (`budgetOf`, `src/lib/sequence.ts`), then ends itself with `finish(tx)` and adds the rest
  under its own key in the same transaction (`loyaltyOrgDaily`). Hyperdrive ends a statement after
  60 s: `withSystem` with `statementMs` goes straight to Postgres.
- Browsers' live updates are WebSockets in `erxes-live` (`src/worker/live`), one Durable Object a room:
  an organisation's (`org:<id>`) or a person's (`person:<account>`). Core lets a browser in as any
  request (`src/worker/liveStreams.ts`) and asks the room for its WebSocket; Server-Sent Events are the
  same, read by core. A room sleeps while nothing changes, and Cloudflare answers its pings. So it keeps
  whom a stream is for with each WebSocket (`Guest`, `src/modules/live/guests.ts`): ids, never a token
  or a cookie, and at most 16 KB.
- The doorbell hears `core_live` and tells only the rooms that hear of a signal
  (`src/worker/doorbell/fanOut.ts`), which it keeps in its storage. It holds the last minute, for browsers
  that come back (`since`, `run`). After it was away every room begins again (`resync`); while it has
  lost Postgres they poll. It listens as Node's server does (`openEar`, `src/modules/live/ear.ts`).
- Each minute a room asks core who may still listen (`LiveAuth`, `src/worker/index.ts`), up to 500 in a
  call. Node's server asks the same of its own streams (`recheck`, `src/modules/live/recheck.ts`).
- The live, doorbell and Discord Workers import no database client of core's, settings or logger: they stay small,
  and types come from `src/modules` as they are. Only the last has zod.
- No HTTP goes to a Durable Object (`core/no-http-object`): an agent's answers one `fetch` of core's own,
  its `watch`.
- `Core` (`src/worker/core.ts`) ran agents and Discord before. It does no work now. Cron has it say that a
  newer deploy runs, so the one of a deploy before ends once what it began is done; until then a message
  for a conversation it holds goes to it (`leaseHolder`, `src/worker/cores.ts`).
- What only Workers have (the bucket, the compute runner) comes from `bindings()`
  (`src/lib/platform.ts`). Code that must differ asks `onWorkers`.
- Calls to outside servers go through `src/lib/outbound.ts`, which has a transport for each.
- `worker.test.ts`, `workerAgents.test.ts`, `workerAgentObjects.test.ts`, `workerDiscord.test.ts`,
  `doorbellWorker.test.ts`, `workerLive.test.ts` and `signInWorker.test.ts` run them in Cloudflare's own
  runtime, the `workerDeploy*` tests through deploys, each a Worker of its own
  (`src/__tests__/workers.ts`). `workerJobs.ts` has queues that break their Worker.
- Workers' `node:crypto` has no `argon2`, and importing it by name stops the Worker from loading:
  `src/worker/argon2.ts` stands in.

## Tests

`useTestServer()` (`src/__tests__/support.ts`) serves the app and gives the typed client:
`client({ user, org })`, `client(token)` or `client({ plugin: HR_SECRET, org })`. `useTwoOrgs()`
sets up two organisations for cross-tenant cases, and `currentToken` (`__tests__/db.ts`) is a
member's token for raw requests. Errors assert as `rejects.toMatchObject({ status, code })`. Raw
`fetch` with `url()` and `headers()` is only for cookies, CSRF, signed links and exports. A change
to `modules/files` updates its TLA+ model: `.agents/skills/verify-models/SKILL.md`. Tests that
need background work done call `settle()` (`__tests__/settle.ts`), which runs the pg-boss
workers until no job is due; `makeDue()` brings delayed and retried jobs forward.
