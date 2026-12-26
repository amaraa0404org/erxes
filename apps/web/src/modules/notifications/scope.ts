import type { PersonalInbox } from '@erxes/core-contract';
import { useInbox } from './useInbox';

/** What an inbox shows: every workspace, or one of them (`workspace`) and an inbox in it. */
export interface Scope {
  workspace?: string;
  source?: string;
}

/**
 * What of `inbox` is in `scope`. `picked` is the workspace it names, or the person's only one:
 * with one there is nothing to tell apart, and one they are no longer in picks nothing. The
 * invitations stand beside the workspaces, so they are out of sight once one of several is picked.
 */
export const within = ({ workspaces, invitations }: PersonalInbox, { workspace }: Scope) => {
  const [first] = workspaces;
  const isOnly = workspaces.length === 1;
  const picked = isOnly ? first : workspaces.find(({ orgId }) => orgId === workspace);

  return { picked, invitations: !picked || isOnly ? invitations : [] };
};

const NOTHING: PersonalInbox = { workspaces: [], invitations: [], browser: false };

/** The workspaces and the one `scope` picks, with how much there is unread, for what is above a list. */
export const useScope = (scope: Scope) => {
  const { data = NOTHING } = useInbox();
  const { workspaces } = data;
  const { picked, invitations } = within(data, scope);

  const unread = (picked ? [picked] : workspaces).reduce(
    (sum, workspace) => sum + workspace.unread,
    0,
  );

  return { workspaces, picked, unread, waiting: unread + invitations.length };
};
