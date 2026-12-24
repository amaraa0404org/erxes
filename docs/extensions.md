# Extensions: add to the server without a fork

An extension is a file beside core that adds ways to sign in and rules for accounts. Core loads it at
start, so you keep running the released image. A [plugin](https://github.com/erxes) adds business
features to a workspace; an extension changes the server for everyone on it.

Google and any OpenID Connect provider need no extension, only [settings](personal-accounts.md).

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
  that browser until `finish`.

`packages/extension/src` has every part with its comments: `accounts.created`, `workspaces.created`
and `workspaces.requiredSignIn`, which makes a workspace open only through one sign-in method.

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

Try it: open the sign-in page. Your button is there, and `GET /core/v1/setup` lists it under `signIn`.
