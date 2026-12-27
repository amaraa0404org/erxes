import type { WorkspaceStatus } from './workspaces';

/** People and the workspaces they have. */
export interface People {
  /** The workspaces this person owns now, by name. */
  workspacesOwnedBy: (accountId: string) => Promise<{ orgId: string; name: string }[]>;
  /**
   * Every workspace they own, by name: closed ones too, and deleted ones until they are removed.
   * `deletedBy` is the owner who deleted it; null when the server did, or it isn't deleted.
   */
  allWorkspacesOwnedBy: (accountId: string) => Promise<
    {
      orgId: string;
      name: string;
      status: WorkspaceStatus;
      deletedAt: string | null;
      deletedBy: string | null;
    }[]
  >;
  /**
   * The workspace this person owns, the first by name. Who owns none gets a new one, as when they
   * make it themselves; called twice, or at the same moment, they still have one. NOT_ENABLED while
   * new workspaces are closed here. Ask only for a person who asked for it themselves.
   */
  ensureOwnWorkspace: (
    accountId: string,
    workspace: { name: string; timezone?: string },
  ) => Promise<{ orgId: string; name: string }>;
}
