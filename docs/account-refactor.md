# Account and membership refactor inventory

The key question for every operation is who should retain the result when somebody
leaves a workspace. A person keeps an account. An organization keeps its records and
the identity of the member responsible for each action. Membership joins the two.
The [product design](profile-and-organization.md) describes the screens.

## Evidence and limits

The [field inventory](account-dependencies.csv) covers the 0194 core schema at
`b233160` and 40 plugin or companion snapshots from the December 15 ERD. It excludes
retired profile infrastructure and alternate copies of the same plugins. Each row
has the source revision or a link to the local snapshot.

- Of 1,223 tables, 681 have at least one field worth checking. These are review
  candidates, not 681 migrations.
- The migrated PostgreSQL catalogue has 33 foreign keys to `core_users` across 25
  tables and 30 distinct member fields. Several composite constraints were written
  directly in SQL. The generated snapshot alone shows only 20 referencing tables.
- The other 870 fields match naming conventions such as `user_id`, `owner_id`,
  `employee_id`, `actor_id`, `assigned_to` and `created_by`. Some refer to customers,
  agents, payroll employees, or external identities. Check the writer and reader
  before changing any. JSON payloads, strings in saved filters, dynamic fields and
  implicit current-user lookups also need runtime tests.

To recheck the database evidence on a migrated core database, run

```sql
SELECT conrelid::regclass AS source_table, conname, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE confrelid = 'public.core_users'::regclass
ORDER BY 1, 2;
```

## Decisions by subsystem

| Boundary                          | Refactor or preserve                                                                                                                                                                                 | Failure to test                                                                                                         |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Account and session               | Issue a personal session independently of the member selected in a tab. Store account security state separately from membership revocation.                                                          | Deactivating one member signs out every workspace, or an organization admin can reset the person's private credentials. |
| Existing logins                   | Require proof for each existing identity. Preserve MFA, recovery codes, lockouts, verified provider subjects and audit records.                                                                      | A shared email silently grants access, or a newly assigned email recovers somebody else's private data.                 |
| Registration and setup            | Keep server bootstrap separate from signing up. An account can have zero memberships. Workspace creation grants an owner membership under the server's provisioning policy.                          | Public registration becomes a path to the first administrator role or bypasses a closed installation.                   |
| Invitations, joining and leaving  | Bind acceptance to the invited identity and workspace. Recheck expiry, prior use, existing membership, last owner and seat limits.                                                                   | A forwarded link attaches an unrelated signed-in person, or leaving deletes the account.                                |
| Team directory                    | Preserve member IDs, work email, employee code, supervisor, department, location, employment dates, roles and status. Retain people who never sign in.                                               | Changing a display name changes voucher identity, or a roster import creates sign-in rights.                            |
| Directory providers               | Keep the external issuer and subject associated with the relevant organization and provider. Apply workspace SSO and step-up requirements on entry.                                                  | Directory deprovisioning removes personal data or a different organization bypasses SSO.                                |
| Support, bots, API keys, portals  | Continue to use distinct types for support visits, employee agents, plugin bots, service principals and customer accounts. Permit only personal browser sessions on personal routes.                 | A support visitor, customer session, scheduled job or plugin opens a human vault.                                       |
| API, plugins and data             | Resolve an active membership before entering tenant RLS. Keep `PluginMember.userId`, `orgId`, owner references, assigned users, mention IDs, approvals and events tied to the same member as before. | A personal ID reaches a plugin or becomes a globally authorized assignee.                                               |
| Preferences and onboarding        | Read account defaults across devices. Keep workspace start pages, training progress, role-specific setup and muted sources associated with the appropriate workspace.                                | A start page opens a record in another tenant or a shared computer inherits a previous login's preferences.             |
| Inbox, search, favorites and tabs | Aggregate authorized results per workspace. Keep source IDs and preserve deep links, including file links, saved views, reports and plugin links.                                                    | Marking one item read changes another, a URL loses its workspace, or a stale result remains after revocation.           |
| Live updates and storage          | Partition subscriptions, response caches, persisted state, drafts and signed links by identity and workspace. End or refresh streams after revocation and account switches.                          | An in-flight result lands in another tab, an old event reappears after sign-out, or an offline cache outlives access.   |
| Integration credentials           | Separate account and organization vaults, lookups, permission checks, OAuth state, refreshes, webhook ownership, tool grants and revocation. Keep provider metadata reusable.                        | A workspace job uses someone's personal key, or reconnecting a personal app breaks an employee.                         |
| Personal assistant                | Attach private conversations, preferences, memory, skills and tool grants to the account. Retain source provenance and recheck workspace reads at each turn, including replay and downloads.         | A user loses workspace access but tool results, citations, files or derived summaries are still disclosed.              |
| AI employees and automation       | Keep agents, customer chats, delegated tasks, schedules, model spend, handoffs, approvals and shared knowledge inside their organization. Validate identity again when queued work executes.         | A delayed job inherits the browser's new selection or substitutes a person's paid provider.                             |
| Billing and licensing             | Count eligible members separately in each organization. Keep subscription IDs, invoices, grants, credit, trials, usage, plans, tax and roles at organization level.                                  | One personal account gets one seat across companies or carries an owner's billing privileges into a member workspace.   |
| Audit, retention and deletion     | Keep historical actors and ownership on organization records. Separate personal security activity from workspace audit logs. Revoke grants and sessions before deleting personal data.               | Removing an account cascades through company history, or administrators see personal prompts and credentials.           |

## Acceptance journeys

1. Register on a configured installation, return to Profile with no workspace, then
   join by invitation. Repeat from an expired link and with a different login.
2. Link two memberships with different roles and a third unrelated user with a matching
   email. Verify private settings, assistant access, search and billing independently.
3. Connect the same provider in Profile and in each organization. Remove one connection,
   refresh an OAuth token, run a scheduled job and confirm each uses only its own grant.
4. Open two tabs. Search for identically named records, edit one, follow a notification
   and download an attachment. Check both the source organization and the recorded actor.
5. Disable a membership during a live stream and an assistant request. Reopen the deep
   link, search history and tool output. Check that the other organization still works.
6. Exercise a member without a login, an AI employee, a portal customer, a support visit
   and a plugin token. Each must keep only its existing authority.
7. Test a new installation, an upgrade with old rows, and rollback on synthetic data.
   Compare member IDs, assignments, invoices and credential ownership before and after.
   Include small screens, keyboard navigation, both themes, and assistive technology.
