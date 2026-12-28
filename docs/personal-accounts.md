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

A person may own 3 workspaces (`CORE_WORKSPACES_PER_PERSON`, or the number in the server's rules,
`workspaces.setRules`); ones they were invited to don't count.
`core_accounts.workspace_limit` gives one person another number:
`update core_accounts set workspace_limit = 10 where email = '…'`.

Many workspaces need one `APP_URL` without `{subdomain}`, a kept `CORE_ENCRYPTION_KEY`, and
`EMAIL_SMTP_URL`, because every account proves its email with a code. The API doesn't start in
production without them.

## Signing in

There is one page, `/sign-in`: it signs in, signs up and gets past a forgotten password. A signed-out
person who opens any other page is sent there, and back to that page after (`?next=`).

1. The person types their email and gets a 6-digit code, new or not. A code lasts 10 minutes and
   allows 5 tries. "Use a password" asks for the password instead, and a passkey asks for neither.
2. The code makes a new person's account. They type their name, keep or change the username made
   from it, may choose a password, then create a workspace or join one that invited them.
3. Every workspace whose member has their proven email is theirs at once. A member with two-factor
   sign-in is added only after that member's own code.

[Better Auth](https://better-auth.com) keeps passwords, codes, sessions and the second factor
(`betterAuth.ts`). Core calls it on the server and doesn't mount its routes, so every way in goes
through the contract and its limits.

"Continue with Google" shows once `GOOGLE_SIGN_IN_CLIENT_ID` and `GOOGLE_SIGN_IN_CLIENT_SECRET` are
set, and any OpenID Connect provider with `OIDC_ISSUER`, `OIDC_CLIENT_ID` and `OIDC_CLIENT_SECRET`.
Register `<APP_URL>/core/v1/sign-in/google/callback` (or `/oidc/callback`) at the provider.
`SIGN_IN_PASSWORD=false` turns passwords off. For your own way to sign in, write an
[extension](extensions.md).

Forgot the password: "Use a password", then "Forgot password?". A code to the same email sets a new one.

**Profile › Password & security** has the password, passkeys, two-factor sign-in and its recovery
codes, the devices signed in, the apps let in and what happened. A change there first asks the person
to confirm it is them: with a passkey if they have one, with the app or a recovery code once
two-factor sign-in is on, else with the password or an emailed code. That holds for 10 minutes, in
that browser session only. Changing the password signs out the other devices.

### Accounts that moved here

An account brought from another server (`core_accounts.email_verified` false) opens the workspaces it
came with, with its old password. Nothing comes to it because of its email until its person proves
the mailbox here: no invitation, no workspace that has a member with it, no page an extension keeps
for that email. A code or Google proves it, and nobody is asked to. Whoever comes in by the mailbox
alone ends the old password, passkeys and sessions, which may be somebody else's; who is signed in
with the password keeps it. Until then only the emailed code confirms it is them, here and for another
site that asks for a fresh sign-in, so nobody who merely knows the password can change how the account
is signed in to. Where the server can't send email, the password confirms.

The members of a workspace that moved here keep the password they have there. With a sign-in server
at its own address, such a workspace shows its own sign-in page, and the password opens that
workspace only. [Moving to a new address](moving-address.md) has the rest.

### Passkeys

A passkey is a key the person's device or password manager keeps, used with their finger, face or
PIN. That makes it both steps at once, so no code follows it. The browser offers it in the email box,
and "Use a passkey" asks for it. It is never the only way in: the email stays, so losing the device
or removing the last passkey locks nobody out. Adding and removing one emails the person.

There is nothing to set. Passkeys belong to the host people sign in at: `APP_URL`'s, or the sign-in
server's once you use one. After moving to another host, people add them again. They need many
workspaces, and a name that browsers open over `https` (or `localhost`), not an IP address.

## A sign-in server at its own address

With many workspaces, people can sign in at an address of its own, such as `id.example.com`, for
erxes and your other sites. `SIGN_IN_URL` on core turns it on, and unsetting it turns it off:
accounts, passwords and everybody's sign-in stay as they are both ways.

It is core's own sign-in in a Worker of its own (`apps/api/wrangler.sign-in.jsonc`), on the same
database with a role that reaches people's accounts and no workspace. A signed-out person goes there
and comes back to the page they wanted with a code, which works once, for a minute, in the browser
that asked. An invitation goes along and is accepted with their click there. A plugin's own way in
stays at erxes, one button away.

A browser is one line in **Password & security** whatever it is signed in to, and signing out
anywhere signs it out everywhere.

**Password & security** is a page of that server too, `/security`: core sends `/profile/security`
there. Another site links to `/enter?next=<page>`, where the page is `/security?back=<its address>`
URL-encoded: whoever is signed in stays so, and the page leads back to a site the server knows.

Another site signs people in as OAuth's code flow with PKCE (S256) does. `SIGN_IN_APPS` names it,
with its callback addresses and the public half of an ES256 key:

1. Send the browser to `/authorize` with `client_id`, `redirect_uri`, `response_type=code`, `state`,
   `code_challenge` and `code_challenge_method=S256`; `ui_locales` picks the language. For something
   that asks who is there now, add `prompt=login`, or `max_age` with how many seconds ago is recent
   enough. Whoever is signed in confirms it is them and stays signed in.
2. `POST /apps/token` with `grant_type=authorization_code`, `code`, `redirect_uri` and
   `code_verifier` answers
   `{ person: { id, email, emailVerified, fullName, username, picture }, session, auth_time }`. Trust
   `email` only with `emailVerified`. `auth_time` is when they last signed in or confirmed, in
   seconds: check it yourself, because a browser can leave `prompt` and `max_age` out.
3. `POST /apps/session` with `session` answers the person, or 401 `SESSION_ENDED` once they signed
   out: ask every few minutes. `POST /apps/session/end` signs them out.

`picture` is an address at the sign-in server that shows that person's picture only in a browser they
are signed in with, on the same site as the server. Allow the server in your page's `img-src`.

The calls are form-encoded and signed with the site's key: `client_id`, `client_assertion_type`
(`urn:ietf:params:oauth:client-assertion-type:jwt-bearer`) and `client_assertion`, a JWT of a minute
at most whose `iss` and `sub` are the site's name and `aud` the server's address.

A key in `SIGN_IN_APPS` that isn't a real P-256 key is refused when the server starts and, before
that, by the deploy command.

[Deploying](../deploy/README.md) has the steps.

## Usernames and finding people

An account has one username, unique on the server whatever its case: 3 to 30 of `a-z`, `0-9`, `_`
and single dots inside. It is made from the person's full name, never from their email, and they
change it in Profile. Their member in every workspace shows the same one. A server with one
workspace has no accounts: there a username is the member's, set in Settings.

Whoever may invite finds people across the server (`people.search`): by the start of a username, 2
characters or more, or by a whole email address. They see a name, a picture and a username, never an
email or a workspace, 6 people at most, 60 searches a minute.

`people.invite` invites the account. Until the person accepts, their member has no email
(`core_users.invited_account_id` says who it is) and the server itself sends the invitation, so the
team list, the audit log and the workspace's email log never show the address.

Someone who declined, left, was removed or let the invitation run out can be invited again. They stay
the same member, so their records stay theirs, with the new role and no old password or API key.
A person who declined 3 times isn't asked by that workspace again; joining starts the count anew.
Whoever was on the team is invited again only by a member who may manage the team.

## Notifications

The bell is the person's, the same in every workspace and in Profile: their notifications from every
workspace they can open, by workspace, and above them the invitations to their email, with **Join**
and **Decline**. A change in any of them arrives at once over one stream (`/personal/stream`),
also on the pages where someone in no workspace waits for one or picks one of several.

## Deleting a workspace

Where people make workspaces themselves, any owner deletes one in Settings › General or on their list
of workspaces (`personal.deleteWorkspace`), once they confirmed it is them in the last 10 minutes and
typed its name. Nobody else can: no admin, no key, no app.

- It closes at once and is removed for good 30 days later (the server's rules may say otherwise), at
  the end of that day in its time zone
  (`purge_at`). Until then any owner restores it from their list (`personal.restoreWorkspace`), as it
  was: a paused one is paused again.
- One that opens only after a sign-in of its own asks for that sign-in here too.
- Every owner is emailed who deleted it, and the others who restored it. Whoever has it open sees that
  it was deleted.
- It takes none of the 3 places. Restoring needs a free one.
- `core_organizations.deleted_by` is the owner who deleted it. Empty, the server did
  (`workspaces.remove`), and only the server restores it.

## What proves what

- Only a code sent to an email, or a provider that checked it, proves the email. Knowing a
  workspace's invitation link doesn't.
- An admin can't set or read a person's password: they invite an email, and that person signs in.
- Each request names its workspace (`X-Erxes-Org`, or `erxesOrg` on file and stream addresses). One
  that names none, as a plugin's picture may, is for the workspace whose page it comes from. Core
  finds the member and checks that it is active and hasn't been signed out since.
- A person's own rows are read inside `withAccount`, a workspace's inside `withOrg`. Neither opens
  the other: an owner can't read a member's personal assistant.
- The personal assistant runs on the person's own AI provider. Without one, the workspace they ask from
  answers with its Erxes AI, and never sees the chat.
- Leaving or being removed from a workspace ends access there and nowhere else. The last owner
  can't leave: they make somebody else owner, or delete it.
- Plugins, API keys, erxes support visits and AI employees never reach the personal API.

| Table                                              | What it holds                                                                    |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| `core_accounts`, `core_account_events`             | Name, username, email, preferences, and what happened to the account             |
| `core_account_identities`                          | How they sign in: a password hash, or who they are at Google or another provider |
| `core_account_sessions`                            | The browsers signed in                                                           |
| `core_account_passkeys`                            | Each passkey's name, public key and when it was last used                        |
| `core_account_two_factors`                         | The authenticator's secret and the recovery codes, encrypted                     |
| `core_account_verifications`, `core_account_codes` | Codes and second steps not used yet (hashed), and how many codes an address got  |
| `core_account_members`                             | Which member of which workspace the account is                                   |
| `core_personal_connections`                        | The person's own keys, sealed for that account                                   |
| `core_personal_threads`, `core_personal_notes`     | Personal assistant chats, memory and skills                                      |
| `core_users`                                       | The member in each workspace: role, department, and the history that names them  |

## Turning it on for a server in use

1. Back up the database, then migrate (`0218_accounts` adds tables; members and records stay as
   they are).
2. Run [the inventory](../tools/profile-inventory.sql). It lists automations that use a member's
   personal connection: connect the service for the workspace instead.
3. Set `CORE_MULTI_ORG=true` and restart. People sign in with the email they had, once with a code,
   and find their workspaces.

A server that had accounts before `0220_account_sign_in` keeps their emails and passwords. Everyone
signs in again, and sets up two-factor sign-in again.

To go back, turn `CORE_MULTI_ORG` off and restart. Members sign in to the workspace again with the
password their member had. Keep the account tables and the encryption key.

The [design](profile-and-organization.md) says what belongs to the person and what to the
workspace, and the [inventory](account-refactor.md) lists every field that names a member.
