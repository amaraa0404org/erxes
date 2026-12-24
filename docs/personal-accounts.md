# Personal accounts in erxes core

Personal accounts, workspace switching and the personal assistant are part of erxes core.
Enterprise Edition is a separate project.

Open **Profile** from your avatar. Use **Profile → Workspaces** to create, link or
open a workspace. The gear beside the workspace name opens **Workspace settings**
for that organization. Core loads **Plan & billing** there from the billing service.

## Start and verify

1. Migrate the database with `pnpm db:migrate` and grant the runtime role as usual.
   Migration `0207_personal_accounts_and_profile` adds account tables, login grants and authenticator
   state. It leaves organization membership IDs, business records and credentials in place.
2. Set `CORE_MULTI_ORG=true` and a single `APP_URL` without a subdomain template.
   Set `CORE_ACCOUNT_REGISTRATION=true` only on installations accepting registration
   and workspace creation. This also requires `CORE_SETUP` and completed installation.
   Configure a persistent encryption key and account SMTP before use outside local testing.
3. Check `GET /core/v1/setup`. The two flags appear as `multiOrg` and `registration`.
   Use a new address to register, then return to `/profile` with zero workspaces.
   Create one and confirm that the first member has the owner role. Invite another
   person and test joining from the emailed link with the invited account.
4. Sign in with an existing member password. Verify each other membership with
   its own credentials under **Workspaces**. Two-factor challenges still apply.
   Use **Password & security → Make my sign-in independent** to choose a separate
   account password and retain the profile, vault and current memberships. This is
   an explicit conversion. The old member login can still reach its workspace and
   links, but it no longer opens the converted account's private data.
5. For an independent login, enable two-factor sign-in under **Password & security**.
   Save the one-use recovery codes. Verify a fresh sign-in and sign out of all devices.
   A password reset ends existing sessions and still requires the second factor.

## Identity and authorization

The browser carries one HttpOnly session cookie. Core accepts a signed member session
during the transition or an independent account session. The account session can
exist with zero memberships. Its token type and audience are distinct and the browser
must supply it by cookie. Workspace API keys, plugins, support visits and assistant
principals cannot reach the personal API.

The web app uses `/core/v1/personal/*`. The server resolves `personOf(context)` from
the cookie. Changing the workspace in another tab cannot select a different profile.
`withAccount` limits database access to one account with forced row-level security.
`withOrg` limits tenant work to one organization. Neither scope grants the other.

| Stored data                                    | Boundary                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `core_accounts`, `core_account_events`         | Account profile, preferences and account events                                                               |
| `core_account_logins`                          | Password hash, versioned grants, recovery token digest, sealed authenticator secret and recovery code digests |
| `core_personal_connections`                    | Encrypted credentials bound to account, provider and connection                                               |
| `core_personal_threads`, `core_personal_notes` | Conversations with their sources, memory and skills                                                           |
| `core_account_members`, `core_account_links`   | Transitional member bindings and verified workspace links                                                     |
| `core_users`                                   | Team identity, permissions, employment details and historical attribution in each workspace                   |

Each workspace page lives under `/o/<orgId>`. Its API requests name the organization
in `X-Erxes-Org`, or `erxesOrg` on file and stream URLs. Core resolves a verified grant
to the existing member and checks the current session version, membership, role and
organization. Losing a grant leaves the independent account and other grants intact.
A matching email alone never attaches an existing membership. A passwordless owner
must transfer ownership before unlinking.

The older `/profile` API under `/core/v1` serves transitional member sessions only.
A member starts with a profile seeded from their name and preferences. Explicit
sharing through this API can give another verified member access to that profile and
its private resources. Linking alone does not share it. A member reset by someone
else or deactivated and re-enabled loses this binding. The data remains stored.
Use independent sign-in before retiring the original membership. Conversion is
blocked for a shared profile, a directory login or memberships using existing MFA.

## Integrations and AI

The destination determines credential ownership. Organization settings contain
workspace connections, AI employees, automations and billing. Profile contains
personal model keys, GitHub tokens, MCP servers and Google Sheets when server OAuth
is configured. Register the Google redirect URI at `<APP_URL>/profile/integrations`.
The resource inspector lists repositories, tool names or spreadsheet titles.
The personal assistant uses the account's own provider, memory and skills. The
workspace selector in a chat lets the user send matching core search results to
that provider. It starts with no workspaces selected. Only share data approved for
that provider. History requires continued access to all sources at the original
membership version and permissions. This implementation provides read-only searches.
It does not execute personal MCP tools, write records or transfer historical files.

## Preflight and rollback

Run [the read-only inventory](../tools/profile-inventory.sql) as a database operator
before enabling this mode. It reports old personal connections, subscription counts,
candidate automation IDs, MCP servers and legacy assistant data. Review published
versions and external webhooks separately. Reconnect private services in Profile.
Configure an organization-owned connection for each affected automation. Old personal
rows remain isolated for rollback. The migration never copies organization keys or
historical conversations into an account.

To stop new signups, disable `CORE_ACCOUNT_REGISTRATION`. To restore the original
organization sign-in, disable `CORE_MULTI_ORG` and restart the API, then sign in again
at the root URL. This also restores the old integration scope rules. Review scheduled
jobs before switching modes. Independent logins and passwordless memberships require
the new mode. Preserve the account tables, encryption keys and billing data. To revert
just this branch, restore the previous core and billing application revisions together,
keeping the database intact. Restore both feature branches to resume.

## Further rollout checks

The [design](profile-and-organization.md) and [dependency inventory](account-refactor.md)
also cover planned work. Automated migration of old credentials, verified registration
email and conversion of MFA or directory-managed member logins remain open.
Profile notifications and the bell can show multiple workspaces. Plugin search and
desktop delivery operate in the current workspace. Recheck each plugin's
permission and data-sharing policy before enabling cross-workspace actions.
