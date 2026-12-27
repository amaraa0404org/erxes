import { type Db, db, perHost, serverRules, workspaceOverrides } from '@erxes/core-db';
import type { ServerRules } from '@erxes/extension';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { planSource } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { logger } from '~/logger';

const log = logger.child({ component: 'rules' });

/** The one row of `core_server_rules`. */
const RULES = 'default';

/** Days a plugin that left the plan stays read-only, when nothing else says. */
const GRACE_DAYS = 7;

/** Days a deleted workspace can be restored, when nothing else says. */
const RESTORE_DAYS = 30;

/** How long a process goes by what it read: a change made elsewhere takes this long at most. */
const KEEP_MS = 30_000;

type Row = typeof serverRules.$inferSelect;

const kept = perHost((): { row: Row | undefined; until: number } | null => null);

/** Drops what this process read, so its next call reads the database. */
export const forgetServerRules = () => kept.clear();

const storedRules = async () => {
  const last = kept.get();

  if (last && last.until > Date.now()) return last.row;

  // No row level security: any scope reads it, and so does none.
  const [row] = await db().select().from(serverRules).where(eq(serverRules.id, RULES)).limit(1);

  kept.set({ row, until: Date.now() + KEEP_MS });

  return row;
};

/** The rules in force: each as set here, else as the server's settings say. */
export const currentServerRules = async (): Promise<ServerRules> => {
  const row = await storedRules();

  return {
    storageLimitMb: row?.storageLimitMb ?? config.files.maxTotalMb ?? null,
    workspacesPerPerson: row?.workspacesPerPerson ?? config.auth.workspacesPerPerson,
    unpaidGraceDays: row?.unpaidGraceDays ?? planSource()?.graceDays ?? GRACE_DAYS,
    deleteRestoreDays: row?.deleteRestoreDays ?? RESTORE_DAYS,
  };
};

/** Days a plugin that left the plan stays read-only, as the rules say now. */
export const unpaidGraceDays = async () => (await currentServerRules()).unpaidGraceDays;

/** What core's own checks allow (`core_server_rules`); null follows the server's settings again. */
const NewRules = z.strictObject({
  storageLimitMb: z.int32().min(100).nullable().optional(),
  workspacesPerPerson: z.int32().min(1).max(100).optional(),
  unpaidGraceDays: z.int32().min(0).max(90).optional(),
  deleteRestoreDays: z.int32().min(1).max(365).optional(),
});

/** Changes the rules given; the others stay as they are. */
export const setServerRules = async (tx: Db, next: Partial<ServerRules>) => {
  const rules = NewRules.safeParse(next);

  if (!rules.success) {
    throw fail('INVALID_INPUT', 'A rule is out of its bounds', {
      issues: rules.error.issues.map(({ path, message }) => ({ path: path.map(String), message })),
    });
  }

  await tx
    .insert(serverRules)
    .values({ id: RULES, ...rules.data })
    .onConflictDoUpdate({
      target: serverRules.id,
      set: { ...rules.data, updatedAt: sql`now()` },
    });

  log.info({ rules: rules.data }, 'server rules changed');
};

/** An override still in force. */
export const overrideInForce = sql`${workspaceOverrides.expiresAt} > now()`;

/**
 * MB a workspace's files may take in the server's storage, in the scope of its organisation; null
 * for no limit. An override in force raises it, and never lowers it.
 */
export const effectiveStorageLimitMb = async (client: Db) => {
  const { storageLimitMb } = await currentServerRules();

  if (storageLimitMb === null) return null;

  const [override] = await client
    .select({ storageLimitMb: workspaceOverrides.storageLimitMb })
    .from(workspaceOverrides)
    .where(overrideInForce)
    .limit(1);

  return Math.max(storageLimitMb, override?.storageLimitMb ?? 0);
};
