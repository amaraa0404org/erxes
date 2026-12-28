import { loyaltyBalances, loyaltyEntries, newId } from '@erxes/core-db';
import { type SQL, sql } from 'drizzle-orm';
import { adminDb } from './db';

const DAY = 24 * 60 * 60_000;

/** Rows of the organisation's table, by a filter of the loyalty columns. */
export const countOf = async (
  table: typeof loyaltyEntries | typeof loyaltyBalances,
  where: SQL | undefined,
) =>
  (
    await adminDb()
      .select({ rows: sql<number>`count(*)`.mapWith(Number) })
      .from(table)
      .where(where)
  )[0]?.rows ?? 0;

/**
 * `owners` balances of the programme, each with an earn of `points` that expired a day ago,
 * written as the ledger keeps them (more than one batch of the job).
 */
export const expiredEarns = async (
  org: string,
  programId: string,
  owners: number,
  points: number,
) => {
  const created = new Date(Date.now() - 40 * DAY);
  const ownerIds = Array.from({ length: owners }, () => newId());

  await adminDb()
    .insert(loyaltyEntries)
    .values(
      ownerIds.map((ownerId) => ({
        id: newId(),
        orgId: org,
        programId,
        ownerType: 'customer' as const,
        ownerId,
        kind: 'earn' as const,
        amount: points,
        expiresAt: new Date(Date.now() - DAY),
        source: 'hr',
        dedupeKey: `seed:${ownerId}`,
        createdAt: created,
      })),
    );
  await adminDb()
    .insert(loyaltyBalances)
    .values(
      ownerIds.map((ownerId) => ({
        orgId: org,
        programId,
        ownerType: 'customer' as const,
        ownerId,
        balance: points,
        earnedLifetime: points,
        lastActivityAt: created,
      })),
    );
};
