export interface Workspace {
  orgId: string;
  name: string;
  subdomain: string;
}

/**
 * `suspended` and `inactive` let nobody in but whoever goes to the extension's own pages to fix it,
 * and everything in the workspace waits: jobs, schedules, messages, visitors' pages.
 */
export type WorkspaceStatus = 'active' | 'suspended' | 'inactive';

/** A workspace as the server's own console shows it. */
export interface WorkspaceRow extends Workspace {
  status: WorkspaceStatus;
  /** Why it is closed, as `setStatus` was told; null while it is open. */
  closedReason: string | null;
  /** Its first owner's email. */
  ownerEmail: string | null;
  /** Members who sign in. */
  seats: number;
  /** `Asia/Ulaanbaatar`: which day it is there. */
  timezone: string;
  createdAt: string;
  /** Deleted, and when it is removed for good; until then it can be restored. */
  deletedAt: string | null;
  purgeAt: string | null;
  /**
   * The email of the owner who deleted it, who can restore it like its other owners; null when
   * `remove` did, and only `restore` brings it back.
   */
  deletedBy: string | null;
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

/** What a workspace is told, in both of erxes' languages. */
export interface WorkspaceNotice {
  /** Told once: a repeat with the same key adds nothing. */
  key: string;
  en: { title: string; body?: string };
  mn: { title: string; body?: string };
  /** The page it opens: `/marketplace`. */
  link: string;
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
  /**
   * Opens it, or closes it for a `reason` its owners read: by email, on the closed page and in the
   * audit log. Write it in their language. They are emailed when it opens again too.
   */
  setStatus: (
    orgId: string,
    ...standing:
      | [status: 'active']
      | [status: Exclude<WorkspaceStatus, 'active'>, why: { reason: string }]
  ) => Promise<void>;
  /**
   * Locks it now and removes it with all its data in 30 days, or at once with `now`. Its owners
   * can't restore it, not even one they had deleted themselves.
   */
  remove: (orgId: string, options?: { now: boolean }) => Promise<void>;
  /** As it was before `remove`: one that was closed stays closed. */
  restore: (orgId: string) => Promise<void>;
  /** Reads its plan again now: something was bought. */
  refreshPlan: (orgId: string) => Promise<void>;
  /**
   * Tells everybody who may install plugins there, in erxes and by email. Nobody can turn it off:
   * keep it to what they must know or decide.
   */
  tell: (orgId: string, notice: WorkspaceNotice) => Promise<void>;
}
