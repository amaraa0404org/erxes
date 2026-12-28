# Extensions: add to the server without a fork

An extension is a file beside core. Core loads it at start, so you keep running the released image. A
[plugin](https://github.com/erxes) adds business features to a workspace; an extension changes the
server for everyone on it.

| It can add                               | With                        |
| ---------------------------------------- | --------------------------- |
| A way to sign in                         | `signIn`                    |
| Rules for who gets an account or gets in | `accounts`, `workspaces`    |
| Plans: which plugins each workspace has  | `plans`                     |
| The Marketplace page                     | `web.store`                 |
| Prices on that page, a Billing page      | `web.plugin`, `web.billing` |
| What a workspace has left to use         | `web.credits`               |
| Pages about the whole server             | `web.pages`                 |
| Its own API and webhooks                 | `fetch`, `publicFetch`      |
| Work on a schedule                       | `jobs`                      |

Core has no hosted edition and no setting for one. Whatever only one deployment needs is an
extension. Google and any OpenID Connect provider need none, only
[settings](personal-accounts.md).

## Write one

```ts
// company.ts
import type { Extension, ExtensionTools } from '@erxes/extension';

export const extension = ({ oidcSignIn }: ExtensionTools): Extension => ({
  name: 'company',
  signIn: [
    // A provider that speaks OpenID Connect
    oidcSignIn({
      id: 'keycloak',
      label: 'Keycloak',
      issuer: 'https://id.example.com/realms/staff',
      clientId: 'erxes',
      clientSecret: process.env.KEYCLOAK_SECRET ?? '',
    }),
    // Anything else: a login and password you check yourself
    {
      kind: 'password',
      id: 'staff',
      label: 'staff number',
      loginLabel: 'Staff number',
      check: async ({ login, password }) => {
        const person = await yourDirectory(login, password);

        return person && { subject: person.id, email: person.email, emailVerified: true };
      },
    },
  ],
  accounts: {
    // Only our own people may have an account
    mayCreate: async ({ email }) => email.endsWith('@example.com'),
  },
});
```

- `subject` is the person's id at that service. It must never change or pass to someone else.
- Say `emailVerified: true` only when the service checked the mailbox. That email opens the
  workspaces it is a member of, so core refuses the person otherwise.
- `id` is kept with each account that signs in with it. Never rename it.
- A service with its own sign-in page but no OpenID Connect (SAML, plain OAuth) is `kind: 'redirect'`
  with `start` and `finish`. Core makes and checks `state`, and keeps your `secret` in a cookie of
  that browser until `finish`. A service that posts its answer works too: `finish` gets the `form`
  with SAML's `SAMLResponse`, whose signature, audience and time are yours to check, best with a
  library. Send core's `state` as `RelayState`, and `redirectUri` is the ACS address.
- `claims` sends the emails it names here instead of asking for a password. With `button: false` they
  are the only ones who come.
- `workspaces.requiredSignIn` makes a workspace open only through one sign-in method.
- `workspaces.removed` is told when a workspace is gone for good: delete what you keep of it elsewhere.

`packages/extension/src` has every part with its comments.

## Sell plans

```ts
plans: {
  read: async ({ orgId }) => ({
    plugins: [{ code: 'sales', tier: 'plus', status: 'active' }],
  }),
},
```

Core installs what the plan has and turns off what it lost: read-only for `graceDays` (7), then off
with its data kept. It keeps the last answer, so a source that is down locks nobody out. Call
`workspaces.refreshPlan(orgId)` when something was bought. One extension at most has `plans`; without
one, every workspace has every plugin.

`plans.prices` says what each plugin costs a month at least, for its card on the Marketplace.

`workspaces.setRules` changes, without a deploy, what every workspace lives by: the storage its files
may take, how many a person owns, the read-only days of an unpaid plugin and the days a deleted
workspace can be restored. A core that runs beside this one follows within 30 seconds.
`workspaces.setStorageOverride` allows one workspace more storage until a day, for a reason.

## Show something

`web` names a Module Federation build. Host it yourself, or answer its files from `publicFetch`: a
`manifestUrl` may be a path, `/core/v1/x/<name>/public/mf-manifest.json`. Core loads its components into its own
pages and gives each one `ExtensionProps`: a `fetch` to your extension, the workspace, the language
and `planChanged`, to call after a purchase.

```ts
web: {
  manifestUrl: 'https://billing.example.com/mf-manifest.json',
  remote: 'billing_ui',
  marketplace: './Plans',
  plugin: './PluginPlans',
  billing: './Billing',
  credits: './Credits',
  pages: [
    {
      path: 'console',
      title: { en: 'Workspaces', mn: 'Ажлын орчнууд' },
      module: './Console',
      visible: ({ email }) => ADMINS.has(email),
    },
  ],
},
```

`store` is the Marketplace page. Without one, core lists the plugins with Install and Uninstall. Its
component gets `store`: the plugins, the plan, the prices, `install` and `uninstall`. It draws what
other extensions add with `store.show`: `marketplace` above the plugins, and `plugin` in one
plugin's own sheet, where it is given the plugin's name. `billing` is Settings › Billing.

`credits` is one small component that core draws in the top bar, the assistant's header, the notice that
AI credits ran out, and the AI settings. `placement` says which, and `onNavigate('/settings/billing')`
opens a page of the workspace. Nothing shows there without it, or while it doesn't load.

`pages` are at `/server/<name>/<path>` and in the menu of Profile, so they need `CORE_MULTI_ORG`.
`visible` only hides the link: check the person again in `fetch`.

## Answer calls

- `/core/v1/x/<name>/…` reaches `fetch` with the `Visitor`: who it is, and their workspace. Only a
  signed-in browser gets there, and a suspended workspace still does, so it can pay. Someone signed
  out who opens such an address signs in first and comes back to it. The `Visitor`'s `email` is
  surely theirs, or empty; `workspace.memberEmail` is what the workspace wrote down, only to write to.
- `/core/v1/x/<name>/public/…` reaches `publicFetch` for anyone, with a rate limit. Check the
  signature of what calls.

## Keep plugins for some people

The server's own plugins come from `CORE_PLUGIN_KEYS`, and every workspace sees them. An extension can
keep others, for people and workspaces it lists:

```ts
await plugins.put({
  name: 'visits',
  publisher: 'company',
  secretHash, // SHA-256 of its client secret, in hex
  manifest: {
    title: 'Visits',
    version: '3',
    api: { url: 'https://visits.example.com' },
    scopes: ['customers:read'],
    network: ['maps.example.com'],
    frame: {
      url: 'https://visits.example.com/ui/3/',
      pages: [{ path: 'today', title: 'Today', icon: 'map-pin' }],
    },
  },
  audience: [{ orgId, accountId }],
  disabled: false,
});
```

- `put` replaces it whole, so say everything each time. A workspace that left `audience` loses the
  plugin at once. `withdraw` takes it from some workspaces, `remove` from all.
- Only the listed person sees it on the Marketplace and may install it, in the listed workspace, when
  their role lets them install plugins. Once installed, its members use it.
- It gets the scopes that person was shown. What a new version asks for waits for them.
- Its manifest has the parts above, `description`, `translations`, `subscriptions`, `jobs` and
  `publicPaths`, and only scopes about a workspace's own records. Anything else is refused.
- With `publicPaths`, ask for the scope `public:answer` too: the person reads that it answers anybody
  on the internet, and until they say yes its paths are 404.
- Its screens open in a sandboxed `iframe` without an origin, which gets a 5-minute token for the
  plugin and nothing of erxes. Set `PLUGIN_FRAMES` of the web Worker to where they are served, so a
  screen can't move its frame to another site. It hears the page to show, the theme, the
  language and the workspace's time zone. The workspace's id is behind the `#` of its address. A
  frame that opens its page later than itself posts `{ type: 'opened' }` when the page shows.
- A page that shows a branch's records may follow the top bar's branch: it posts
  `{ type: 'follows', branch: true }` through its port, and its context has `branchIds` (the branch
  and the ones under it) while one is picked. Every page says so for itself.
- Plans neither sell it nor turn it off, and auto-install leaves it alone. Your extension may:
  `limitAccess` says that it needs access from now on. The workspaces it runs in at that moment keep
  it for good, and any other needs `setAccess` before it can install. `read_only` lets it read, `off`
  turns it off with its data kept, and `full` turns it on again. Core keeps what you said last and
  changes nothing by its own clock. `openAccess` ends it.
- `CORE_PLUGIN_KEYS` wins: a plugin of the server's own takes the name, and the kept one goes.

`people.workspacesOwnedBy(accountId)` says which workspaces a person owns at that moment, and
`allWorkspacesOwnedBy` has the closed and deleted ones too. `ensureOwnWorkspace(accountId, { name })`
makes one for a person who owns none, and answers with the one they own otherwise. The new one skips
the welcome steps, so a page you send them to opens at once.

`installations.counts()` says how many workspaces have each plugin, without naming them, and
`installations.find(orgId, plugin)` when one workspace installed it and removed it. The `Visitor`'s
`managesPlugins` says whether the person may do that.

## Keep something

`store(name)` keeps small values in core's database; `take` reads one and removes it in the same step,
for what may be used once. `workspaces` lists, creates, suspends, removes
and restores every workspace on the server. `list` goes by name, by who used erxes last or by age, and
finds one by any member's email; `totals` counts them all, and `details` says why something doesn't work
in one: its owners, storage, emails and plugins. `resumeEmails` lets one's emails go out again after they
stopped by themselves; with `EMAIL_MANAGED` its own admins can't. `setStatus` closes one with a reason its owners read by
email and on its closed page: nothing runs in it until it is `active` again. And `workspaces.tell` puts a notice in the inbox and
email of everybody who may install plugins in one. An extension with more data than that has its own
database, or calls a service of its own.

`closeMany` suspends or removes several at once for one reason, and each owner gets one email. With
`workspaces.contact` set, an owner of a closed or removed one gets a button that writes to the
extension's `/appeal` (`packages/extension/src/index.ts`).

`fetch`, `publicFetch` and `jobs` use web-standard `Request` and `Response`. Keep to them and to
`fetch`, without Node's own modules, and the same file can move to another runtime later.

## Run it

`ERXES_EXTENSIONS` lists the files, separated by commas. Node runs TypeScript as it is, as long as
the types can simply be removed.

```yaml
# deploy/docker-compose.override.yml
services:
  api:
    environment:
      ERXES_EXTENSIONS: /app/extensions/company.ts
    volumes:
      - ./extensions:/app/extensions:ro
```

An extension with packages of its own is bundled into one `.js` file first. The API doesn't start
when a file is missing or wrong, and says which one. An extension runs inside the API with its
secrets, so load only code you trust.

On Cloudflare Workers core reads no files, and `ERXES_EXTENSIONS` does nothing. Export your
extensions as `EXTENSIONS` from a file like `apps/api/src/worker/extensions.ts`, and deploy with
`WORKER_EXTENSIONS=/path/to/that/file.ts`.

Try it: open the sign-in page. Your button is there, and `GET /core/v1/setup` lists it under `signIn`.
