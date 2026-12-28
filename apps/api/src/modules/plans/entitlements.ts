import {
  caller,
  enterScope,
  entitlements,
  type EntitledPlugin,
  organizations,
  runAs,
  system,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { Plan } from '@erxes/extension';
import { eq } from 'drizzle-orm';
import { planSource } from '~/extensions/extensions';
import { fail } from '~/http/errors';
import { afterAnswer } from '~/lib/afterAnswer';
import { lockKeys } from '~/lib/locks';
import { oneRow } from '~/lib/rows';
import { inOrder } from '~/lib/sequence';
import { logger } from '~/logger';
import { recordAudit } from '~/modules/audit/audit.service';
import { notDeleted } from '~/modules/organizations/live';
import { unpaidGraceDays } from '~/modules/organizations/serverRules';
import { accessOfPlugin, type EntitlementRow } from './access';
import { reconcilePlugins } from './reconcile';
import { keptPlans } from './standing';

const log = logger.child({ component: 'plans' });

/** A kept answer older than this is read again (in the background). */
const FRESH_MS = 60_000;

/** How long a request waits for a plan that was never read. */
const FIRST_READ_MS = 3_000;

/** Drops this process's cached answer (the next request reads the database). */
export const forgetEntitlements = (orgId: string) => keptPlans().delete(orgId);

const describe = (list: EntitledPlugin[] = []) =>
  list
    .map((plugin) => `${plugin.code}:${plugin.tier}:${plugin.status}`)
    .toSorted()
    .join(',');

/** Plugins that disappeared are marked lapsed (kept while still gone); ones that came back are cleared. */
const lapsedAfter = (before: EntitlementRow | undefined, answer: Plan, now: Date) => {
  const codes = new Set(answer.plugins.map((plugin) => plugin.code));
  const lapsed: Record<string, string> = {};

  for (const [code, since] of Object.entries(before?.lapsed ?? {}))
    if (!codes.has(code)) lapsed[code] = since;

  for (const plugin of before?.plugins ?? [])
    if (!codes.has(plugin.code) && !lapsed[plugin.code]) lapsed[plugin.code] = now.toISOString();

  return lapsed;
};

/** Stores the plan, makes installations follow, and audits what changed as the system. */
const storeAnswer = (orgId: string, name: string, answer: Plan) =>
  withOrg(orgId, async (tx) => {
    // Two may read the first plan at once: the second one finds nothing changed.
    await lockKeys(tx, [`plan:${orgId}`]);

    const [before] = await tx.select().from(entitlements).for('update').limit(1);

    const now = new Date();

    const values = {
      plugins: answer.plugins,
      bundles: answer.bundles ?? [],
      lapsed: lapsedAfter(before, answer, now),
      fetchedAt: now,
      lastError: null,
    };

    const row = oneRow(
      await tx
        .insert(entitlements)
        .values({ orgId, ...values })
        .onConflictDoUpdate({ target: entitlements.orgId, set: values })
        .returning(),
    );

    const changes = await reconcilePlugins(tx, row, now);

    if (
      !before ||
      describe(before.plugins) !== describe(row.plugins) ||
      before.bundles.join(',') !== row.bundles.join(',') ||
      changes.length
    ) {
      await runAs(system('plan read'), () =>
        recordAudit(tx, {
          action: 'plan.changed',
          targetType: 'organization',
          targetId: orgId,
          targetLabel: name,
          metadata: {
            plugins: { before: before?.plugins ?? null, after: row.plugins },
            bundles: { before: before?.bundles ?? null, after: row.bundles },
            lapsed: row.lapsed,
            installations: changes,
          },
        }),
      );
    }

    return row;
  });

/** The plan can't be read: the stored answer stays in force, with the error noted. */
const keepWithError = (orgId: string, error: unknown) => {
  log.warn({ org: orgId, err: error }, 'could not read the plan; keeping the last answer');

  const message = error instanceof Error ? error.message : String(error);

  return withOrg(orgId, async (tx) => {
    const [row] = await tx
      .update(entitlements)
      .set({ lastError: message.slice(0, 300) })
      .returning();

    return row ?? null;
  });
};

const storedEntitlements = (orgId: string) =>
  withOrg(orgId, async (tx) => (await tx.select().from(entitlements).limit(1))[0] ?? null);

const fetchEntitlements = async (orgId: string) => {
  const source = planSource();

  if (!source) return storedEntitlements(orgId);

  const [org] = await withSystem('plan: organisation', (tx) =>
    tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        subdomain: organizations.subdomain,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1),
  );

  if (!org) return null;

  const answer = await source.read(org).then(
    (value) => ({ value }),
    (error: unknown) => ({ error }),
  );

  if ('error' in answer) return keepWithError(orgId, answer.error);

  return storeAnswer(orgId, org.name, answer.value);
};

/**
 * Reads what the organisation has from the plan source and stores it: plugins
 * that disappeared are marked lapsed (read-only, then off), ones that came
 * back are cleared, installations follow. If it can't be read the stored
 * answer stays in force. Changes are audited as the system.
 */
export const refreshEntitlements = async (orgId: string) => {
  const row = await fetchEntitlements(orgId);

  keptPlans().set(orgId, { row, at: Date.now() });

  return row;
};

/**
 * The organisation's standing and plan for a request: from this process's
 * cache, else the database; a stale plan is used while a fresh one is fetched
 * in the background; the very first time, the plan source is waited for
 * (`firstReadMs` at most, then the organisation is let in and read again later).
 */
export const entitlementsOf = async (
  orgId: string,
  firstReadMs = FIRST_READ_MS,
): Promise<EntitlementRow | null> => {
  const hit = keptPlans().get(orgId);

  if (hit && Date.now() - hit.at < FRESH_MS) return hit.row;

  const row = await storedEntitlements(orgId);

  if (!planSource()) {
    keptPlans().set(orgId, { row, at: Date.now() });

    return row;
  }

  const refresh = () => {
    // In transactions of its own: whoever asks may have one open, which must not wait on the source.
    const fresh = enterScope(caller(), orgId, () => refreshEntitlements(orgId)).catch(
      (error: unknown) => {
        log.warn({ org: orgId, err: error }, 'plan refresh failed');

        return row;
      },
    );

    // Whoever stops waiting for it, the next request finds what it stored.
    afterAnswer(fresh);

    return fresh;
  };

  if (row?.fetchedAt) {
    keptPlans().set(orgId, { row, at: Date.now() });

    if (Date.now() - row.fetchedAt.getTime() > FRESH_MS) void refresh();

    return row;
  }

  return Promise.race([
    refresh(),
    new Promise<typeof row>((resolve) => setTimeout(() => resolve(row), firstReadMs)),
  ]);
};

/** Hourly: every organisation read again, and read-only plugins past their grace turned off. */
export const refreshAllEntitlements = async () => {
  if (!planSource()) return 0;

  const orgs = await withSystem('plan: organisations', (tx) =>
    tx.select({ id: organizations.id }).from(organizations).where(notDeleted),
  );

  let refreshed = 0;

  // One organisation at a time: the plan source is not asked for all of them at once.
  await inOrder(orgs, (org) =>
    refreshEntitlements(org.id)
      .then(() => (refreshed += 1))
      .catch((error: unknown) => log.warn({ org: org.id, err: error }, 'plan refresh failed')),
  );

  return refreshed;
};

/** Before installing: only plugins in the plan (402; the Marketplace sells the rest). */
export const assertPluginInPlan = async (
  orgId: string,
  plugin: Parameters<typeof accessOfPlugin>[1],
) => {
  const plan = await entitlementsOf(orgId);
  const access = accessOfPlugin(plan, plugin, await unpaidGraceDays());

  if (access === 'off' || access === 'read_only') {
    throw fail('NOT_IN_PLAN', `${plugin.name} is not in your plan`);
  }
};
