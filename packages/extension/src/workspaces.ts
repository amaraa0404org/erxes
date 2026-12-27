import type { ManagedAccess } from './plugins';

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

/** Open, closed for a reason, or waiting to be removed. */
export type WorkspaceState = 'active' | 'closed' | 'deleted';

/** A workspace as the server's own console shows it. */
export interface WorkspaceRow extends Workspace {
  status: WorkspaceStatus;
  /** Why it is closed, as `setStatus` was told; null while it is open. */
  closedReason: string | null;
  /** Why it is deleted, as `remove` was told; null when its owner did it. */
  deletedReason: string | null;
  /** Its first owner who can sign in now; null: none can. */
  ownerEmail: string | null;
  /** Members who can sign in now: not those still invited. */
  people: number;
  /** Bytes of files in the server's storage. */
  storage: number;
  /** `Asia/Ulaanbaatar`: which day it is there. */
  timezone: string;
  createdAt: string;
  /** When a member last had it in front of them, to the hour; null: nobody ever did. */
  lastUsedAt: string | null;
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
  /** Part of a name, an address or any member's email. */
  search?: string;
  /** Only these. */
  ids?: string[];
  /** Those waiting to be removed are only under `deleted`. All of them by default. */
  show?: WorkspaceState;
  /** By `name` unless said otherwise; `used`: the last used first, `new`: the newest first. */
  order?: 'name' | 'used' | 'new';
  /** The `next` of the page before, in the same order. */
  after?: string | null;
  /** 50 by default, 200 at most. */
  limit?: number;
}

/** What all open workspaces come to. */
export interface WorkspaceTotals {
  active: number;
  /** Made since `createdSince`. */
  created: number;
  /** Used by a member since `usedSince`. */
  used: number;
  /** Members who can sign in now. */
  people: number;
  /** Those whose emails stopped by themselves, the longest first; 200 at most. */
  emailsHalted: { orgId: string; name: string; since: string }[];
}

/** A plugin a workspace installed: it runs there, or something other than its admin turned it off. */
export interface WorkspacePlugin {
  name: string;
  title: { en: string; mn: string };
  publisher: string | null;
  access: ManagedAccess;
  /** Why erxes stopped it, such as too many deletions in a few minutes; null: it didn't. */
  stopped: string | null;
}

/** Somebody core writes to, and in which language. */
export interface WorkspacePerson {
  /** Their account; null for a member without one. */
  accountId: string | null;
  name: string;
  email: string;
  language: 'en' | 'mn';
}

/** Why something doesn't work in one workspace. */
export interface WorkspaceDetails {
  owners: WorkspacePerson[];
  /** Bytes its files may take, an override counted in; null: no limit. */
  storageLimit: number | null;
  /** The override in force; null: none. */
  storageOverride: StorageOverride | null;
  /** Whether an owner lets erxes support in, and who is in now. */
  supportAccess: { enabled: boolean; activeVisits: SupportVisitNow[] };
  emails: {
    sentToday: number;
    /** Emails a day; null: no limit. */
    limit: number | null;
    /**
     * Too many came back or were marked as spam, so erxes stopped them: since when, and how many of
     * those sent before it. Null while they go out.
     */
    halted: { since: string; sent: number; bounced: number; complained: number } | null;
    /** Who reads the reason of `resumeEmails`. */
    readers: WorkspacePerson[];
  };
  plugins: WorkspacePlugin[];
}

/**
 * What every workspace of the server lives by. Each is what `setRules` set, else what the server's
 * settings say.
 */
export interface ServerRules {
  /** MB a workspace's files may take in the server's storage; null: no limit. */
  storageLimitMb: number | null;
  /** Workspaces a person may own. */
  workspacesPerPerson: number;
  /** Days a plugin that left the plan stays read-only before it turns off. */
  unpaidGraceDays: number;
  /** Days a deleted workspace can be restored before it is removed. */
  deleteRestoreDays: number;
}

/** More storage for one workspace than the rules give, until `expiresAt`. */
export interface StorageOverride {
  limitMb: number;
  reason: string;
  expiresAt: string;
  /** Who allowed it, as the server's console names them. */
  grantedBy: string;
}

export interface StorageOverrideRow extends StorageOverride, Workspace {}

/** A visit of erxes support that still lets its member in. */
export interface SupportVisitNow {
  staffName: string;
  staffEmail: string;
  reason: string;
  endsAt: string;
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

/**
 * Every workspace on the server, for an extension that manages them. `was` is how it stood when
 * somebody decided to change it: when it stands otherwise by then, nothing changes and
 * WORKSPACE_CHANGED is thrown.
 */
export interface Workspaces {
  /** `total`: how many the search finds on all its pages. */
  list: (
    query?: WorkspaceSearch,
  ) => Promise<{ rows: WorkspaceRow[]; next: string | null; total: number }>;
  get: (orgId: string) => Promise<WorkspaceRow | null>;
  totals: (since: { createdSince: Date; usedSince: Date }) => Promise<WorkspaceTotals>;
  details: (orgId: string) => Promise<WorkspaceDetails | null>;
  /** The rules in force on this server. */
  rules: () => Promise<ServerRules>;
  /**
   * Changes the rules given, without a deploy: a server beside this one follows within 30 seconds.
   * A null `storageLimitMb` goes back to the server's own setting. INVALID_INPUT out of bounds.
   */
  setRules: (next: Partial<ServerRules>) => Promise<ServerRules>;
  /** The overrides in force, the soonest to end first. */
  listStorageOverrides: () => Promise<StorageOverrideRow[]>;
  /**
   * More storage for one workspace until a day, in place of any it had, and said in its audit log.
   * NOT_FOUND for one that is deleted or gone, INVALID_INPUT for a day that is past.
   */
  setStorageOverride: (orgId: string, override: StorageOverride) => Promise<void>;
  /** Back to the rules. Nothing to do where there is no override. */
  clearStorageOverride: (orgId: string) => Promise<void>;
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
      | [status: 'active', how?: { was?: WorkspaceState }]
      | [status: Exclude<WorkspaceStatus, 'active'>, how: { reason: string; was?: WorkspaceState }]
  ) => Promise<void>;
  /**
   * Lets its emails go out again after they stopped by themselves, for a `reason` its admins read.
   * The day's limit goes down a step. With managed email (`EMAIL_MANAGED`) only this does it.
   * WORKSPACE_CHANGED when they aren't stopped.
   */
  resumeEmails: (orgId: string, why: { reason: string }) => Promise<void>;
  /**
   * Locks it now and removes it with all its data when the restore window of the rules ends, or at
   * once with `now`. Its owners can't restore it, not even one they had deleted themselves. They are
   * emailed the `reason`.
   */
  remove: (
    orgId: string,
    options?: { now: boolean; reason?: string; was?: WorkspaceState },
  ) => Promise<void>;
  /**
   * As it was before `remove`: one that was closed stays closed. WORKSPACE_CHANGED when it isn't
   * deleted.
   */
  restore: (orgId: string) => Promise<void>;
  /**
   * `setStatus` to `suspended` (`pause`) or `remove` (`delete`) for several at once, all or none,
   * for one `reason`. Each owner gets one email that names all of theirs. `skipped`: those there is
   * nothing to do to, as one that is closed already (`pause`), one `remove` deleted (`delete`) or
   * one that is gone.
   */
  closeMany: (
    orgIds: string[],
    how: { action: 'pause' | 'delete'; reason: string },
  ) => Promise<{ changed: string[]; skipped: string[] }>;
  /** Reads its plan again now: something was bought. */
  refreshPlan: (orgId: string) => Promise<void>;
  /**
   * Tells everybody who may install plugins there, in erxes and by email. Nobody can turn it off:
   * keep it to what they must know or decide.
   */
  tell: (orgId: string, notice: WorkspaceNotice) => Promise<void>;
}
