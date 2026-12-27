import type { WorkspaceStatus } from './workspaces';

/** People and the workspaces they have, read when asked. */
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
}
