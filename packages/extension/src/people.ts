/** People and the workspaces they have, read when asked. */
export interface People {
  /** The workspaces this person owns now, by name. */
  workspacesOwnedBy: (accountId: string) => Promise<{ orgId: string; name: string }[]>;
}
