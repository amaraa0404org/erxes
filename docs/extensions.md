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

`pages` are at `/server/<name>/<path>` and in the menu of Profile, so they need `CORE_MULTI_ORG`.
`visible` only hides the link: check the person again in `fetch`.

## Answer calls

- `/core/v1/x/<name>/…` reaches `fetch` with the `Visitor`: who it is, and their workspace. Only a
  signed-in browser gets there, and a suspended workspace still does, so it can pay.
- `/core/v1/x/<name>/public/…` reaches `publicFetch` for anyone, with a rate limit. Check the
  signature of what calls.

## Keep something

`store(name)` keeps small values in core's database. `workspaces` lists, creates, suspends, removes
and restores every workspace on the server. An extension with more data than that has its own
database, or calls a service of its own.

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
