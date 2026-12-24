export interface Workspace {
  orgId: string;
  name: string;
  subdomain: string;
}

/** `suspended` and `inactive` let nobody in but whoever goes to the extension's own pages to fix it. */
export type WorkspaceStatus = 'active' | 'suspended' | 'inactive';

/** A workspace as the server's own console shows it. */
export interface WorkspaceRow extends Workspace {
  status: WorkspaceStatus;
  /** Its first owner's email. */
  ownerEmail: string | null;
  /** Members who sign in. */
  seats: number;
  createdAt: string;
  /** Deleted, and when it is removed for good; until then it can be restored. */
  deletedAt: string | null;
  purgeAt: string | null;
}

export interface WorkspaceSearch {
  /** Part of a name, address or owner's email. */
  search?: string;
  /** Those waiting to be removed are only under `deleted`. All of them by default. */
  show?: 'active' | 'closed' | 'deleted';
  /** The `next` of the page before. */
  after?: string | null;
  /** 50 by default, 200 at most. */
  limit?: number;
}

/** Every workspace on the server, for an extension that manages them. */
export interface Workspaces {
  /** By name. */
  list: (query?: WorkspaceSearch) => Promise<{ rows: WorkspaceRow[]; next: string | null }>;
  get: (orgId: string) => Promise<WorkspaceRow | null>;
  /** Makes a workspace and its owner, who signs in with that email. */
  create: (workspace: {
    name: string;
    subdomain?: string;
    country?: string;
    owner: { email: string; fullName?: string };
  }) => Promise<{ orgId: string }>;
  setStatus: (orgId: string, status: WorkspaceStatus) => Promise<void>;
  /** Locks it now and removes it with all its data in 30 days, or at once with `now`. */
  remove: (orgId: string, options?: { now: boolean }) => Promise<void>;
  restore: (orgId: string) => Promise<void>;
  /** Reads its plan again now: something was bought. */
  refreshPlan: (orgId: string) => Promise<void>;
}
