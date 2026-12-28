import { isSameName } from '@erxes/core-contract';
import {
  entitlements,
  files,
  organizations,
  runAs,
  system,
  type Transaction,
  users,
  withAccount,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { WorkspaceState } from '@erxes/extension';
import { and, count, eq, gt, isNotNull, lte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { extensions } from '~/extensions/extensions';
import { budgetOf, inOrder, repeatWhile } from '~/lib/sequence';
import { logger } from '~/logger';
import { recordAudit } from '~/modules/audit/audit.service';
import { asMember } from '~/modules/auth/account.service';
import { purgeDeletedFiles } from '~/modules/files/cleanup';
import { defineJob } from '~/modules/jobs/jobs';
import { recordAccountEvent } from '~/modules/personal/activity';
import { assertPlaceFor, holdPlaces } from '~/modules/personal/places';
import { forgetEntitlements } from '~/modules/plans/entitlements';
import { tellOwnersOfStanding } from './closingNotices';
import { currentServerRules } from './serverRules';
import { assertState, standingOf } from './standing';
import { giveTimeBack } from './timeBack';

const log = logger.child({ component: 'workspaces' });

/**
 * When a workspace deleted now is removed for good: the rules' restore window from now, at the end
 * of that day where it is, as "until January 26" says.
 */
export const lastMoment = async () => {
  const { deleteRestoreDays } = await currentServerRules();

  return sql`(
    date_trunc('day', (now() + make_interval(days => ${deleteRestoreDays})) at time zone ${organizations.timezone})
    + interval '1 day' - interval '1 millisecond'
  ) at time zone ${organizations.timezone}`;
};

/** What one job deletes of a workspace's files, 500 a round; the rest is left to the next one. */
const FILES_BUDGET = { rounds: 4, ms: 20_000 };

/**
 * A plugin's request that was under way can write after the removal, as plugins' tables have no
 * foreign key to the organisation. By now every token of its members has ended: look once more.
 */
const LATE_ROWS_MS = 24 * 3600 * 1000;

/** How long the removal of one workspace's rows may take. */
const PURGE_MS = 30 * 60_000;

/**
 * The statements here can't be undone, so each names its workspace: one that trusted row level
 * security alone would close or empty every workspace the day that is off.
 */
const isWorkspace = (orgId: string) => eq(organizations.id, orgId);

const deletionKey = (orgId: string) => `saas.workspace.delete:${orgId}`;

/**
 * Deletes stored files, whose bytes go before the rows that name them, and answers whether some are
 * left for another job. Throws when none could be deleted: then trying again later may help.
 */
const purgeFiles = async (orgId: string) => {
  await withOrg(orgId, (tx) =>
    tx
      .update(files)
      .set({ status: 'deleting', updatedAt: sql`now()` })
      .from(organizations)
      .where(
        and(isWorkspace(orgId), eq(files.orgId, organizations.id), ne(files.status, 'deleting')),
      ),
  );

  const budget = budgetOf(FILES_BUDGET);
  let deleted = 0;

  await repeatWhile(FILES_BUDGET.rounds, async () => {
    const round = await purgeDeletedFiles(0, orgId);

    deleted += round;

    return round > 0 && budget.goesOn();
  });

  const [left] = await withOrg(orgId, (tx) =>
    tx
      .select({ files: count() })
      .from(files)
      .innerJoin(organizations, eq(organizations.id, files.orgId))
      .where(isWorkspace(orgId)),
  );

  if (left?.files && !deleted) throw new Error(`${left.files} stored files are not deleted yet`);

  return Boolean(left?.files);
};

/** `goOn` leaves the rest to another job, when one can't delete all its files. */
const purgeWorkspace = async (
  orgId: string,
  late: boolean,
  goOn: () => Promise<void>,
): Promise<void> => {
  // Only a workspace still deleted and due: restored or deleted again later is a no-op.
  // Restoring needs `purge_at` in the future, so once it is due, nothing can restore it; one that
  // is being restored this moment is waited for.
  const [org] = await withOrg(orgId, (tx) =>
    tx
      .select({
        due: sql<boolean>`${and(isNotNull(organizations.deletedAt), lte(organizations.purgeAt, sql`now()`))}`,
      })
      .from(organizations)
      .where(isWorkspace(orgId))
      .limit(1)
      .for('no key update'),
  );

  if (org && !org.due) return;

  if (await purgeFiles(orgId)) return goOn();

  const purge = async (tx: Transaction) => {
    const result = await tx.execute<{ rows: number }>(
      sql`select core_purge_organization(${orgId}) as rows`,
    );

    if (!late) {
      await workspaceDeletionJob.enqueue(tx, {
        orgId,
        payload: { late: true },
        dedupeKey: `${deletionKey(orgId)}:late`,
        runAt: new Date(Date.now() + LATE_ROWS_MS),
      });
    }

    return result.rows[0]?.rows ?? 0;
  };

  // One transaction for all of it: a large workspace takes longer than a request may.
  const rows = await withSystem('delete a workspace', purge, { statementMs: PURGE_MS });

  forgetEntitlements(orgId);

  if (!late) log.info({ orgId, rows }, 'workspace deleted');
  else if (rows) log.warn({ orgId, rows }, 'rows written after the workspace was deleted');

  // Last, as only a removal that happened is told. One that fails is told again when the job retries.
  await inOrder(extensions(), async ({ workspaces }) => workspaces?.removed?.(orgId));
};

/**
 * Removes a deleted workspace once its restore window ends: its stored files, then its rows in
 * every table, core's and plugins' (`core_purge_organization`). Safe to run again.
 */
export const workspaceDeletionJob = defineJob({
  queue: 'saas.workspace.delete',
  payload: z.object({ late: z.boolean().default(false) }),
  // Its files, then the one statement that takes up to `PURGE_MS`.
  timeoutSeconds: PURGE_MS / 1000 + 300,
  concurrency: 1,
  whileClosed: 'a deleted workspace is closed, and this removes it',
  handle: ({ orgId, payload, dedupeKey, finish }) =>
    purgeWorkspace(orgId, payload.late, () =>
      withOrg(orgId, async (tx) => {
        await finish(tx);
        // Under the same key, which is free again: this job ended just before.
        await workspaceDeletionJob.enqueue(tx, {
          orgId,
          payload,
          dedupeKey: dedupeKey ?? undefined,
        });
      }),
    ),
});

/** An owner who deletes or restores their own workspace; none of them, and it is the server's. */
interface ByOwner {
  /** Their member there. */
  userId: string;
  accountId: string;
}

/** The workspace, held until its change is saved: two changes at once come one after the other. */
const heldWorkspace = async (tx: Transaction, orgId: string, by?: ByOwner) => {
  const [org] = await tx
    .select({
      name: organizations.name,
      deletedAt: organizations.deletedAt,
      purgeAt: organizations.purgeAt,
      deletedBy: organizations.deletedBy,
    })
    .from(organizations)
    .where(isWorkspace(orgId))
    .for('no key update');

  if (!org || !by) return org;

  // Read once it is held: they may have been an owner until a moment ago.
  const [owner] = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, by.userId), eq(users.role, 'owner'), eq(users.status, 'active')))
    .limit(1);

  return owner && org;
};

/** Who did it, when and to which workspace: in its audit log, and in the owner's own activity. */
const record = async (
  tx: Transaction,
  { orgId, name, by, reason }: { orgId: string; name: string; by?: ByOwner; reason?: string },
  done: 'deleted' | 'restored',
) => {
  await withOrg(orgId, (scoped) =>
    runAs(by ? asMember({ id: by.userId, role: 'owner' }) : system('server console'), () =>
      recordAudit(scoped, {
        action: `organization.${done}`,
        targetType: 'organization',
        targetId: orgId,
        targetLabel: name,
        changes: reason ? { reason: [null, reason] } : undefined,
      }),
    ),
  );

  if (by) {
    await withAccount(by.accountId, (scoped) =>
      recordAccountEvent(scoped, by.accountId, `account.workspace_${done}`, { workspace: name }),
    );
  }
};

/**
 * `now`: at once. `by`: an owner of it, who typed its name as `named`. `reason`: why the server's
 * own did it, for its owners. `was`: only while it stands so. `untold`: whoever asked emails the
 * owners.
 */
type Deletion =
  | { now: boolean; reason?: string; was?: WorkspaceState; untold?: boolean; by?: undefined }
  | {
      now: false;
      reason?: undefined;
      was?: undefined;
      untold?: undefined;
      by: ByOwner;
      named: string;
    };

/**
 * Locks the organisation: nobody gets in from now on, and the job removes it when the restore
 * window ends, or at once with `now` (asking again with `now` cuts a window short). Null when
 * there is no such workspace (removed before), or `by` doesn't own it. One that is deleted already
 * stays as it is for an owner; the server's own deletion takes it out of its owners' hands.
 */
export const startWorkspaceDeletion = async (orgId: string, how: Deletion) => {
  const deleted = await withSystem('delete a workspace', async (tx) => {
    const { now, by, reason, was, untold } = how;
    const before = await withOrg(orgId, (scoped) => heldWorkspace(scoped, orgId, by));

    if (!before) return null;

    if (was) assertState(was, (await withOrg(orgId, (scoped) => standingOf(scoped, orgId))).state);

    // Another owner was a moment earlier: it is theirs, and everybody is told already.
    if (by && before.deletedAt) return before;

    if (by && !isSameName(how.named, before.name)) {
      const message = `Type the workspace's name: ${before.name}`;

      throw fail('INVALID_INPUT', message, { issues: [{ path: ['name'], message }] });
    }

    const windowEnds = await lastMoment();

    const [org] = await withOrg(orgId, (scoped) =>
      scoped
        .update(organizations)
        .set({
          deletedAt: sql`coalesce(${organizations.deletedAt}, now())`,
          purgeAt: now ? sql`now()` : sql`coalesce(${organizations.purgeAt}, ${windowEnds})`,
          deletedBy: by?.userId ?? null,
          deletedReason: reason ?? null,
        })
        .where(isWorkspace(orgId))
        .returning({ deletedAt: organizations.deletedAt, purgeAt: organizations.purgeAt }),
    );

    if (!org?.deletedAt || !org.purgeAt) return null;

    log.info({ orgId, byOwner: Boolean(by), purgeAt: org.purgeAt }, 'workspace deleted');

    // Before it closes: an alert about it is a job like any other.
    if (!before.deletedAt) await record(tx, { orgId, name: before.name, by, reason }, 'deleted');

    await tx
      .insert(entitlements)
      .values({ orgId, orgStatus: 'inactive', fetchedAt: new Date(0) })
      // One that was closed before keeps its reason, which `restoreWorkspace` goes by.
      .onConflictDoUpdate({
        target: entitlements.orgId,
        set: { orgStatus: 'inactive' },
        setWhere: eq(entitlements.orgStatus, 'active'),
      });

    // Removed at once, there is nothing they could still do.
    const news = !now && !untold && (!before.deletedAt || before.deletedBy);

    if (news) await tellOwnersOfStanding(tx, orgId);

    await workspaceDeletionJob.enqueueAt(tx, {
      orgId,
      payload: {},
      dedupeKey: deletionKey(orgId),
      runAt: org.purgeAt,
    });

    return org;
  });

  forgetEntitlements(orgId);

  return deleted;
};

/** Opens a restored workspace, unless it was closed for a reason before it was deleted. */
const openRestored = async (tx: Transaction, orgId: string) => {
  const [standing] = await tx
    .select({ reason: entitlements.closedReason })
    .from(entitlements)
    .innerJoin(organizations, eq(organizations.id, entitlements.orgId))
    .where(isWorkspace(orgId))
    .limit(1);

  if (!standing || standing.reason !== null) return;

  await giveTimeBack(tx, orgId);
  await tx
    .update(entitlements)
    .set({ orgStatus: 'active' })
    .from(organizations)
    .where(and(isWorkspace(orgId), eq(entitlements.orgId, organizations.id)));
};

/**
 * What an owner's restoring needs besides being in time: a workspace the server deleted isn't
 * theirs to bring back, and it takes one of the places they have.
 */
const assertMayRestore = async (tx: Transaction, by: ByOwner, deletedBy: string | null) => {
  if (!deletedBy) throw fail('NOT_ALLOWED', 'Only who runs this server can restore it');

  await assertPlaceFor(tx, by.accountId);
};

/**
 * Undoes a deletion within its restore window: the workspace opens again, unless it was closed for
 * a reason before (`setStatus` opens that one). Its waiting job finds nothing to do. False when it
 * wasn't deleted.
 * RESTORE_TOO_LATE once the window ended, NOT_FOUND once it is gone or `by` doesn't own it, and
 * TAKEN when another workspace has its subdomain now.
 */
export const restoreWorkspace = async (orgId: string, by?: ByOwner) => {
  const restored = await withSystem('restore a workspace', async (tx) => {
    // The places they have, before the workspace: a new one takes a place in this order too.
    if (by) await holdPlaces(tx, by.accountId);

    const org = await withOrg(orgId, (scoped) => heldWorkspace(scoped, orgId, by));

    if (!org) throw fail('NOT_FOUND', 'No such workspace');

    // Not deleted: nothing to undo.
    if (!org.deletedAt) return false;

    if (by) await assertMayRestore(tx, by, org.deletedBy);

    await withOrg(orgId, async (scoped) => {
      const [open] = await scoped
        .update(organizations)
        .set({
          deletedAt: null,
          purgeAt: null,
          deletedBy: null,
          deletedReason: null,
          updatedAt: sql`now()`,
        })
        // The clock, not when this began: the removal may have started while it waited.
        .where(and(isWorkspace(orgId), gt(organizations.purgeAt, sql`clock_timestamp()`)))
        .returning({ id: organizations.id });

      if (!open) {
        throw fail('RESTORE_TOO_LATE', 'Its restore window ended: it is being removed');
      }

      await openRestored(scoped, orgId);
    });
    await tellOwnersOfStanding(tx, orgId, { by: by?.userId });
    await record(tx, { orgId, name: org.name, by }, 'restored');

    return true;
  });

  forgetEntitlements(orgId);

  if (restored) log.info({ orgId, byOwner: Boolean(by) }, 'workspace restored');

  return restored;
};
