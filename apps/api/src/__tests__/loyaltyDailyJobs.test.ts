import { events, loyaltyBalances, loyaltyEntries, withOrg } from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { queue } from '~/modules/jobs/jobs';
import { loyaltyOrgDaily } from '~/modules/loyalty/daily';
import { adminDb, useTestDatabase } from './db';
import { countOf, expiredEarns } from './loyaltyDaily.fixture';
import { settleOnly } from './settle';
import { useTwoOrgs } from './support';

/** More than two jobs take: each looks at 2,000. */
const OWNERS = 4_600;

const jobsOf = async (orgId: string) => {
  const { rows } = await adminDb().execute<{ state: string; tries: number; first: boolean }>(sql`
    select state::text, retry_count as tries, data -> 'payload' -> 'after' = 'null' as first
    from core_queue.job where name = 'loyalty.daily.org' and data ->> 'orgId' = ${orgId}
    order by created_on
  `);

  return rows;
};

describe('the daily loyalty run as jobs', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  it('goes on in the next job until every balance was looked at, once', async () => {
    const programme = { name: 'Club', pointValue: 1, plugins: ['hr'], expiryMonths: 1 };
    const ours = await t.owner().loyaltyPrograms.create(programme);
    const theirs = await t.other().loyaltyPrograms.create(programme);

    await expiredEarns(t.ids.org, ours.id, OWNERS, 10);
    await expiredEarns(t.ids.otherOrg, theirs.id, 3, 10);
    await queue().send('loyalty.daily', {});
    await settleOnly(['loyalty.daily', 'loyalty.daily.org']);

    const jobs = await jobsOf(t.ids.org);

    expect(jobs.length).toBeGreaterThanOrEqual(3);
    expect(jobs.map(({ first }) => first)).toEqual(jobs.map((_, index) => index === 0));
    expect(jobs.every(({ state, tries }) => state === 'completed' && tries === 0)).toBe(true);
    expect(await jobsOf(t.ids.otherOrg)).toHaveLength(1);

    const expired = and(eq(loyaltyEntries.programId, ours.id), eq(loyaltyEntries.kind, 'expire'));
    const emptied = and(eq(loyaltyBalances.programId, ours.id), eq(loyaltyBalances.balance, 0));

    const [seen] = await adminDb()
      .select({
        owners: sql<number>`count(distinct ${loyaltyEntries.ownerId})`.mapWith(Number),
        points: sql<number>`sum(${loyaltyEntries.amount})`.mapWith(Number),
      })
      .from(loyaltyEntries)
      .where(expired);

    const [run] = await adminDb()
      .select({
        times: sql<number>`count(distinct ${loyaltyBalances.dailyCheckedAt})`.mapWith(Number),
      })
      .from(loyaltyBalances)
      .where(eq(loyaltyBalances.programId, ours.id));

    const [told] = await adminDb()
      .select({ rows: sql<number>`count(*)`.mapWith(Number) })
      .from(events)
      .where(and(eq(events.orgId, t.ids.org), eq(events.type, 'core.loyalty.changed')));

    expect(await countOf(loyaltyEntries, expired)).toBe(OWNERS);
    expect(seen).toEqual({ owners: OWNERS, points: -10 * OWNERS });
    expect(await countOf(loyaltyBalances, emptied)).toBe(OWNERS);
    expect(told?.rows).toBe(OWNERS);
    // Every job of a run is of the run's own time.
    expect(run?.times).toBe(1);

    // An attempt that starts over, as after its Worker was lost, finds nothing left to do.
    await withOrg(t.ids.org, (tx) =>
      loyaltyOrgDaily.enqueue(tx, {
        orgId: t.ids.org,
        payload: { now: new Date().toISOString(), after: null },
        dedupeKey: t.ids.org,
      }),
    );
    await settleOnly(['loyalty.daily.org']);
    expect(await countOf(loyaltyEntries, expired)).toBe(OWNERS);
  });
});
