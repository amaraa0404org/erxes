import {
  entitlements,
  files,
  organizations,
  type Transaction,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, count, eq, gt, isNotNull, isNull, lte, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { extensions } from '~/extensions/extensions';
import { inOrder, repeatWhile } from '~/lib/sequence';
import { logger } from '~/logger';
import { purgeDeletedFiles } from '~/modules/files/cleanup';
import { defineJob } from '~/modules/jobs/jobs';
import { forgetEntitlements } from '~/modules/plans/entitlements';
import { tellOwnersOfStanding } from './closingNotices';

const log = logger.child({ component: 'workspaces' });

/** How long a deleted workspace can be restored before it is removed for good. */
const RESTORE_WINDOW = '30 days';

/** 500 files a round: 100 000 files an attempt; a larger workspace finishes on the next one. */
const FILE_ROUNDS = 200;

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

/** Stored files first: their bytes go before the rows that name them. */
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

  await repeatWhile(FILE_ROUNDS, async () => (await purgeDeletedFiles(0, orgId)) > 0);

  const [left] = await withOrg(orgId, (tx) =>
    tx
      .select({ files: count() })
      .from(files)
      .innerJoin(organizations, eq(organizations.id, files.orgId))
      .where(isWorkspace(orgId)),
  );

  if (left?.files) throw new Error(`${left.files} stored files are not deleted yet`);
};

const purgeWorkspace = async (orgId: string, late: boolean): Promise<void> => {
  // Only a workspace still deleted and due: restored or deleted again later is a no-op.
  // Restoring needs `purge_at` in the future, so once it is due, nothing can restore it.
  const [org] = await withOrg(orgId, (tx) =>
    tx
      .select({
        due: sql<boolean>`${and(isNotNull(organizations.deletedAt), lte(organizations.purgeAt, sql`now()`))}`,
      })
      .from(organizations)
      .where(isWorkspace(orgId))
      .limit(1),
  );

  if (org && !org.due) return;

  await purgeFiles(orgId);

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
  timeoutSeconds: 3600,
  concurrency: 1,
  whileClosed: 'a deleted workspace is closed, and this removes it',
  handle: ({ orgId, payload }) => purgeWorkspace(orgId, payload.late),
});

/**
 * Locks the organisation: nobody gets in from now on, and the job removes it when the restore
 * window ends, or at once with `now` (asking again with `now` cuts a window short). Null when
 * there is no such workspace (removed before).
 */
export const startWorkspaceDeletion = async (orgId: string, { now }: { now: boolean }) => {
  const deleted = await withSystem('delete a workspace', async (tx) => {
    const [before] = await withOrg(orgId, (scoped) =>
      scoped
        .select({ deletedAt: organizations.deletedAt })
        .from(organizations)
        .where(isWorkspace(orgId))
        .for('update'),
    );

    const [org] = await withOrg(orgId, (scoped) =>
      scoped
        .update(organizations)
        .set({
          deletedAt: sql`coalesce(${organizations.deletedAt}, now())`,
          purgeAt: now
            ? sql`now()`
            : sql`coalesce(${organizations.purgeAt}, now() + ${RESTORE_WINDOW}::interval)`,
        })
        .where(isWorkspace(orgId))
        .returning({
          subdomain: organizations.subdomain,
          deletedAt: organizations.deletedAt,
          purgeAt: organizations.purgeAt,
        }),
    );

    if (!org?.deletedAt || !org.purgeAt) return null;

    log.info({ orgId, subdomain: org.subdomain, purgeAt: org.purgeAt }, 'workspace deleted');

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
    if (!before?.deletedAt && !now)
      await withOrg(orgId, (scoped) => tellOwnersOfStanding(scoped, orgId));

    await workspaceDeletionJob.enqueueAt(tx, {
      orgId,
      payload: {},
      dedupeKey: deletionKey(orgId),
      runAt: org.purgeAt,
    });

    return { deletedAt: org.deletedAt, purgeAt: org.purgeAt };
  });

  forgetEntitlements(orgId);

  return deleted;
};

/**
 * Undoes a deletion within its restore window: the workspace opens again, unless it was closed for
 * a reason before (`setStatus` opens that one). Its waiting job finds nothing to do.
 * RESTORE_TOO_LATE once the window ended, NOT_FOUND once it is gone, and TAKEN when another
 * workspace has its subdomain now.
 */
export const restoreWorkspace = async (orgId: string) => {
  const state = await withOrg(orgId, async (tx) => {
    const [org] = await tx
      .select({ deletedAt: organizations.deletedAt })
      .from(organizations)
      .where(isWorkspace(orgId))
      .limit(1);

    if (!org) return 'gone';

    // Not deleted: nothing to undo.
    if (!org.deletedAt) return 'open';

    const [restored] = await tx
      .update(organizations)
      .set({ deletedAt: null, purgeAt: null, updatedAt: sql`now()` })
      .where(and(isWorkspace(orgId), gt(organizations.purgeAt, sql`now()`)))
      .returning({ id: organizations.id });

    if (!restored) return 'too late';

    await tx
      .update(entitlements)
      .set({ orgStatus: 'active' })
      .from(organizations)
      .where(
        and(
          isWorkspace(orgId),
          eq(entitlements.orgId, organizations.id),
          isNull(entitlements.closedReason),
        ),
      );
    await tellOwnersOfStanding(tx, orgId);

    return 'restored';
  });

  forgetEntitlements(orgId);

  if (state === 'gone') throw fail('NOT_FOUND', 'No such workspace');

  if (state === 'too late') {
    throw fail('RESTORE_TOO_LATE', 'Its restore window ended: it is being removed');
  }

  if (state === 'restored') log.info({ orgId }, 'workspace restored');
};
