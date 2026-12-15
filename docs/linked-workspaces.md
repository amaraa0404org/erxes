# Linked workspaces and billing

Use the `feat/organization-billing` branches in the private `erxes-ee` and `billing-logic`
repositories. The [local launcher](https://github.com/erxes/billing-logic/blob/feat/organization-billing/integration/README.md)
starts both repositories together, creates two organizations in a fresh PostgreSQL instance and
explains how to stop or revert the integration.

## Link existing memberships

1. Sign in to the organization you want to use as home.
2. Open the organization menu beside the erxes logo and choose **Link or unlink**.
3. Confirm your current password and the other membership's email and password. Supply the
   authenticator code if required. Directory-managed memberships cannot use password linking.
4. Choose an organization in the top bar. Open the other organization in another tab to use
   both at once. The role shown in each tab is the member's role in that organization.

A shared email never creates a link. Accounts with different email addresses can be linked.
The original member IDs, roles and ownership of records stay in place. The home organization
is the one you signed in to. The chooser remembers which workspace you last opened, but its
selection cannot grant access.

On the shared sign-in page, core checks up to ten memberships for an email address. If
the password matches several active memberships, choose which one to sign in to and
complete its two-factor challenge if required. A directory sign-in starts at the
organization's own `/o/<organizationId>/` path. Invitations and password resets open
that same path. Requesting a reset from a workspace sends a link for that membership
only. From the root page, up to ten matching memberships can each receive a link.

## What changes in core

- Set `CORE_MULTI_ORG=true` on the API. Use a single `APP_URL` origin. The browser opens
  `/o/<organizationId>/` and sends `X-Erxes-Org` on scoped requests. Streams and direct file
  links use `erxesOrg`. The session cookie stays bound to the member who signed in.
- Migration `0194_account_links` adds a table under forced row-level security. Each request
  resolves the linked member, current role and session validity before accessing tenant data.
  Unlinking, disabling a member or an administrative password reset invalidates access.
- Switching reloads the destination workspace so in-memory queries, plugin credentials and
  assistant conversations start in its scope. Links to records stay with their original
  workspace. The assistant works in one organization at a time.
- Set `BILLING_API_URL` and `BILLING_SHARED_SECRET_FILE` on the API. Give billing-api the
  same secret through its server environment. Set `PUBLIC_BILLING_UI_URL` to the trusted
  billing UI manifest when building web. Never put the shared secret in a public variable.
- **Settings → Plan & billing** mounts `billing_ui/BillingSettings` directly. Core checks
  the organization and signs a one-minute assertion for each billing operation. Owners can
  manage billing. Members see a plan summary. A failed remote load leaves a read-only
  summary and retry action when the billing API is available.

## Limits and rollback

This branch exercises existing core authentication with explicit membership links. It does
not migrate customer accounts, replace production SaaS entitlement enforcement or enable
cross-organization assistant queries. The local launcher uses example prices and internal
invoices. No production provider configuration is required.

For a reversible shutdown, stop billing writes, set `CORE_MULTI_ORG=false`, remove the two
billing API settings and restart core. Open the root application URL. The original sign-ins
and Plan page work independently. For a code rollback, restore the core base
`0b4b2555e3f7e3ce11ad759b66aead0970089573` and stop the billing services. Leave the added
tables in place to preserve links, invoices and subscriptions. Stopping the local disposable
database removes its data.
