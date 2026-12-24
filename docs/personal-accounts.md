# Accounts and workspaces

A person has one account. It opens every workspace they are a member of. This is part of core,
for self-hosters too.

## Two kinds of server

|                   | One workspace (default)                | Many workspaces (`CORE_MULTI_ORG=true`)                                 |
| ----------------- | -------------------------------------- | ----------------------------------------------------------------------- |
| Who signs in      | A member of the workspace              | A person; the account opens `/o/<org id>/` for each of their workspaces |
| How people get in | An invitation link sets their password | They sign up, or join from an invitation to their email                 |
| New workspaces    | First-run setup makes the only one     | Anyone, with `CORE_ACCOUNT_REGISTRATION=true`                           |
| Personal data     | On the member                          | On the account: profile, sign-in, personal assistant and integrations   |

Many workspaces need one `APP_URL` without `{subdomain}`, a kept `CORE_ENCRYPTION_KEY`, and
`EMAIL_SMTP_URL`, because every account proves its email with a code. The API doesn't start in
production without them.

## Signing in

1. The person types their email. Someone with a password gets the password field; anyone else gets
   a 6-digit code by email. A code lasts 10 minutes and allows 5 tries.
2. A new person types their name and may choose a password. Then they create a workspace or join one
   that invited them.
3. Every workspace whose member has their proven email is theirs at once. A member with two-factor
   sign-in is added only after that member's own code.

"Continue with Google" shows once `GOOGLE_SIGN_IN_CLIENT_ID` and `GOOGLE_SIGN_IN_CLIENT_SECRET` are
set, and any OpenID Connect provider with `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`.
Register `<APP_URL>/core/v1/sign-in/google/callback` (or `/oidc/callback`) at the provider.
`SIGN_IN_PASSWORD=false` turns passwords off. For your own way to sign in, write an
[extension](extensions.md).

Forgot the password: a code to the same email sets a new one. Changing it needs the current password
or a code, and signs out the other devices. Two-factor sign-in and its recovery codes are in
**Profile › Password & security**.

## What proves what

- Only a code sent to an email, or a provider that checked it, proves the email. Knowing a
  workspace's invitation link doesn't.
- An admin can't set or read a person's password: they invite an email, and that person signs in.
- Each request names its workspace (`X-Erxes-Org`, or `erxesOrg` on file and stream addresses). Core
  finds the member and checks that it is active and hasn't been signed out since.
- A person's own rows are read inside `withAccount`, a workspace's inside `withOrg`. Neither opens
  the other: an owner can't read a member's personal assistant.
- The personal assistant runs on the person's own AI provider. Without one, the workspace they ask from
  answers with its Erxes AI, and never sees the chat.
- Leaving or being removed from a workspace ends access there and nowhere else. The last owner can't
  leave.
- Plugins, API keys, erxes support visits and AI employees never reach the personal API.

| Table                                          | What it holds                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| `core_accounts`, `core_account_events`         | Name, preferences, and what happened to the account                             |
| `core_account_logins`                          | Email, password hash, two-factor secret (sealed) and recovery codes (hashed)    |
| `core_account_members`                         | Which member of which workspace the account is                                  |
| `core_personal_connections`                    | The person's own keys, sealed for that account                                  |
| `core_personal_threads`, `core_personal_notes` | Personal assistant chats, memory and skills                                     |
| `core_users`                                   | The member in each workspace: role, department, and the history that names them |

## Turning it on for a server in use

1. Back up the database, then migrate (`0217_accounts` adds tables; members and records stay as
   they are).
2. Run [the inventory](../tools/profile-inventory.sql). It lists automations that use a member's
   personal connection: connect the service for the workspace instead.
3. Set `CORE_MULTI_ORG=true` and restart. People sign in with the email they had, once with a code,
   and find their workspaces.

To go back, turn `CORE_MULTI_ORG` off and restart. Members sign in to the workspace again with the
password their member had. Keep the account tables and the encryption key.

The [design](profile-and-organization.md) says what belongs to the person and what to the
workspace, and the [inventory](account-refactor.md) lists every field that names a member.
