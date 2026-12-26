import {
  INBOX_NEWEST,
  type InboxWorkspace,
  type PendingInvitation,
  type PersonalInbox,
  type PersonalNotification,
} from '@erxes/core-contract';

/** Something that came while the page was open; `workspace` when the person is in several. */
export type Arrival =
  | { notification: PersonalNotification; workspace?: InboxWorkspace }
  | { invitation: PendingInvitation };

interface Seen {
  ids: Set<string>;
  /** Older ones may have been there before the first look, behind the newest. */
  since: string;
}

/** What each workspace held at the last look, and the invitations then. */
export interface Known {
  workspaces: Map<string, Seen>;
  invitations: Set<string>;
}

const sentAs = ({ orgId, expiresAt }: PendingInvitation) => `${orgId}/${expiresAt}`;

/**
 * What is new in `inbox` since `known`, and what to know from now on. Nothing is new at the first
 * look, nor in a workspace just joined: what it holds was there already.
 */
export const arrivalsSince = (known: Known | null, inbox: PersonalInbox) => {
  const arrivals: Arrival[] = [];
  const isOneOfSeveral = inbox.workspaces.length > 1;

  const workspaces = new Map(
    inbox.workspaces.map((workspace) => {
      const { orgId, notifications } = workspace;
      const before = known?.workspaces.get(orgId);

      if (!before) {
        const since = notifications.length < INBOX_NEWEST ? '' : notifications.at(-1)?.createdAt;

        return [orgId, { ids: new Set(notifications.map(({ id }) => id)), since: since ?? '' }];
      }

      const fresh = notifications.filter(
        ({ id, createdAt, readAt }) => !before.ids.has(id) && createdAt >= before.since && !readAt,
      );

      for (const notification of fresh)
        arrivals.push({ notification, workspace: isOneOfSeveral ? workspace : undefined });

      return [orgId, { ...before, ids: new Set([...before.ids, ...fresh.map(({ id }) => id)]) }];
    }),
  );

  const invitations = new Set(inbox.invitations.map(sentAs));

  if (known) {
    for (const invitation of inbox.invitations)
      if (!known.invitations.has(sentAs(invitation))) arrivals.push({ invitation });
  }

  return { arrivals, known: { workspaces, invitations } };
};
