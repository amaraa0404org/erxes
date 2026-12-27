import {
  agentEscalations,
  authTokens,
  automationRuns,
  entitlements,
  oauthRefreshTokens,
  organizations,
  type Transaction,
} from '@erxes/core-db';
import { and, eq, gt, isNotNull, isNull, type SQL, sql, type SQLWrapper } from 'drizzle-orm';
import { ESCALATION_QUEUE } from '~/modules/assistant/names';
import { ADVANCE_QUEUE } from '~/modules/automations/runs';

/**
 * No limit comes sooner after the opening: what people did just before the closing waits in the
 * queue too, and is looked at first.
 */
const CATCH_UP = sql`now() + interval '5 minutes'`;

type Later = (limit: SQLWrapper) => SQL;

interface Wait {
  id: string;
}

/** Waiting invitations lost no time while nobody could accept them. */
const extendInvitations = (tx: Transaction, closedAt: Date, lost: SQL) =>
  tx
    .update(authTokens)
    .set({ expiresAt: sql`${authTokens.expiresAt} + ${lost}` })
    .where(
      and(
        eq(authTokens.purpose, 'invite'),
        isNull(authTokens.usedAt),
        gt(authTokens.expiresAt, closedAt),
      ),
    );

/** A connected app that couldn't renew its token meanwhile is still connected. */
const extendConnections = (tx: Transaction, closedAt: Date, lost: SQL) =>
  tx
    .update(oauthRefreshTokens)
    .set({ expiresAt: sql`${oauthRefreshTokens.expiresAt} + ${lost}` })
    .where(
      and(
        isNull(oauthRefreshTokens.usedAt),
        isNull(oauthRefreshTokens.revokedAt),
        gt(oauthRefreshTokens.expiresAt, closedAt),
      ),
    );

/** An automation waiting for something to happen goes on waiting; a plain delay just passes. */
const extendRuns = (tx: Transaction, later: Later) =>
  tx
    .update(automationRuns)
    .set({ waitingUntil: later(automationRuns.waitingUntil) })
    .where(and(eq(automationRuns.status, 'waiting'), isNotNull(automationRuns.waitEvent)))
    .returning({ id: automationRuns.id });

/** So does a question an AI employee's work has for a member. */
const extendQuestions = (tx: Transaction, later: Later) =>
  tx
    .update(agentEscalations)
    .set({ expiresAt: later(agentEscalations.expiresAt) })
    .where(eq(agentEscalations.status, 'open'))
    .returning({ id: agentEscalations.id });

/** The jobs that end these waits, moved like their limits. One statement for any number of them. */
const moveJobs = async (
  tx: Transaction,
  later: Later,
  { orgId, queue, key, waits }: { orgId: string; queue: string; key: string; waits: Wait[] },
) => {
  if (!waits.length) return;

  await tx.execute(sql`
    update core_queue.job set start_after = ${later(sql`start_after`)}
    where name = ${queue} and state < 'active' and data->>'orgId' = ${orgId}
      and data->'payload'->>${key} = any(${sql.param(waits.map(({ id }) => id))}::text[])
  `);
};

/**
 * Before a closed organisation opens, in the transaction that opens it: whatever waits for a
 * person gets the time back in which nobody could act. The jobs that waited are let go right after
 * (`core_standing_changed`), so a limit that is moved here isn't late.
 */
export const giveTimeBack = async (tx: Transaction, orgId: string) => {
  const [standing] = await tx
    .select({ closedAt: entitlements.closedAt })
    .from(entitlements)
    .innerJoin(organizations, eq(organizations.id, entitlements.orgId))
    .where(eq(organizations.id, orgId))
    .limit(1);

  const closedAt = standing?.closedAt;

  if (!closedAt) return;

  const lost = sql`(now() - ${closedAt.toISOString()}::timestamptz)`;
  const later: Later = (limit) => sql`greatest(${limit} + ${lost}, ${CATCH_UP})`;

  await extendInvitations(tx, closedAt, lost);
  await extendConnections(tx, closedAt, lost);
  await moveJobs(tx, later, {
    orgId,
    queue: ADVANCE_QUEUE,
    key: 'runId',
    waits: await extendRuns(tx, later),
  });
  await moveJobs(tx, later, {
    orgId,
    queue: ESCALATION_QUEUE,
    key: 'escalationId',
    waits: await extendQuestions(tx, later),
  });
};
