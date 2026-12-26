# Profile and organization settings

This is the design for the personal profile branch. See the [refactor inventory](account-refactor.md)
for the existing dependencies, migration rules and checks needed before rollout.

## How people enter erxes

| Where the person starts | What they see next                                                                  | What must survive                                        |
| ----------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------- |
| First visit             | One **Sign in** page, which also creates an account                                 | A link to an invitation or a specific record             |
| New account             | Their own Profile with **Create workspace** and **Join from invitation**            | They can leave and return without creating a company     |
| Existing member         | Their intended destination, or a choice of workspaces with Profile always available | Their personal assistant and preferences                 |
| Invitation              | Workspace name, invited identity, and a way to accept or switch account             | Existing memberships, even if the invitation has expired |
| Directory sign-in       | The named workspace's provider and any required verification                        | An explicit return to that workspace                     |
| Recovery                | A neutral confirmation and a single-use link                                        | The intended account, without exposing other memberships |
| Last workspace lost     | Profile and ways to join or create another workspace                                | Private settings and access to independent personal data |

Use the avatar for Profile, the workspace name to switch organizations, the adjacent gear
for workspace settings and the app grid for installed products. Keep the last organization's
branding, plan banner, plugin widgets and onboarding checklist out of Profile. Changing a personal
preference should never require asking a workspace owner for permission.

Keep the name of the acting identity visible when someone connects a provider, changes a
billing plan, accepts an invitation, runs a tool, or sends a message. Show a short explanation
when access has ended and offer a way back to Profile. Do not silently switch to another
organization's copy of a record or retry using another identity.

## What stays with you

You sign in to a personal account. Open **Profile** from the top bar at `/profile`, even
before choosing a workspace. The workspace menu offers a settings shortcut for each
organization. Both destinations name whose settings you are editing. Opening a workspace
in another tab leaves the first tab alone.

| Area           | Profile                                                                                   | Organization                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Identity       | Name, avatar, sign-in and recovery, MFA, sessions, linked memberships and invitations     | Membership, work address, job title, department, role, access policy, directory and SSO requirements                                       |
| Preferences    | Language, theme, layout, record opening, notification delivery and per-workspace mutes    | Shared defaults, required notices and organization email                                                                                   |
| Integrations   | Your connected accounts, personal API credentials, OAuth grants and connectors            | Shared service accounts, organization OAuth apps, webhooks, app installations, event subscriptions and service credentials                 |
| AI             | Personal assistant, chats, appearance, model, personal memory, skills and connected tools | AI employees, their instructions, memory, skills, models, allowed tools, automation, usage and budgets                                     |
| Administration | Your organizations and the role you hold in each                                          | General with files and support; Team with roles, structure and chat; Payments with exchange rates and loyalty; billing; audit; recycle bin |
| Extensions     | Personal tool preferences and grants                                                      | Data model, plugins and their settings, portals, API access, MCP server and event delivery                                                 |

## What the top bar does

- The organization picker sets the destination for workspace pages and the default
  target for a new action. Changing it keeps your Profile and personal assistant open.
- Favorites, tabs and recent destinations retain the organization ID with each link.
  Search and notifications can show all accessible workspaces or one selected workspace.
  Notifications belong to the person: one bell everywhere, with invitations to join in it. Each result shows its organization and opens there. Apps and actions still depend on
  installation, membership, permissions and plan in that organization.
- The personal assistant has one history. A conversation can reference more than one
  workspace. Show the sources and the selected destination for each action. If two
  organizations have a customer named Acme, ask which Acme before editing either record.
  A workspace switch never redirects a pending edit.
- On loss of access, remove that workspace from results and prevent access to its
  protected context, including cached previews, attachments, search results and tool
  output in history. Keep private preferences and unrelated personal conversations.

## Who owns a connection

The page determines ownership. A connection created under `/profile/integrations`
belongs to the account. A connection created under
`/o/<organizationId>/settings/integrations` belongs to that organization.
The form shows the destination by name. It has no ownership selector. Both pages can
reuse the provider catalogue and form components. The server checks authorization for
the destination on every read, write, token refresh, callback and use.

For example, connecting a calendar in Profile makes it available to your personal
assistant across workspaces. Connecting Tuul's calendar inside Tuul lets Tuul's
authorized employees and automations use it. Northwind cannot see or use it. Removing
your personal calendar leaves both organizations' calendars intact.

Organization jobs, AI employees and service accounts never borrow a member's credential.
The personal assistant uses your personal provider. It does not silently charge one
organization for work in another. Where an organization permits use of its own tools,
run the action as the current member under that organization's permissions and audit it
there. The user must have permission to share the requested data with the selected
provider. Private credentials never enter a model prompt.

## Migration and rollback

1. Establish an account identifier that survives membership changes. Keep existing
   member IDs and tenant records. Verify control before linking. Matching email addresses
   alone establish no relationship.
2. Keep existing organization connections in place, including the two separate Anthropic
   connections in Tuul and Northwind. Never promote a shared secret to personal use.
3. Map each old personal connection to its verified account. Preserve the source and
   distinguish duplicates. Require reconnection when the original OAuth grant is tied
   to an organization. Flag dependent organization jobs for an administrator to reconnect.
4. Preserve source permissions on prior chats, memory and files. Keep organization work
   with the organization. Do not copy company records into permanent personal memory.
5. Test both a single membership and linked memberships, different roles, simultaneous
   tabs, a disabled membership, revocation during a request, and the same provider in
   all three locations. Restore the earlier workspace behaviour without dropping tables
   or deleting new personal data.
