import type { ConditionGroup } from '@erxes/core-contract';
import { customers } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { rule, useContacts } from './contacts.fixture';
import { adminDb, useTestDatabase } from './db';

const CREATED = 'subject.createdAt';

/** A filter as a list sends it: the days, and the zone they start in. */
const days = (from: string, to: string, zone?: string): ConditionGroup => ({
  match: 'all',
  rules: [
    { path: CREATED, op: 'gte', value: from, ...(zone && { zone }) },
    { path: CREATED, op: 'lte', value: to, ...(zone && { zone }) },
  ],
});

const cameAt = (id: string, at: string) =>
  adminDb()
    .update(customers)
    .set({ createdAt: new Date(at) })
    .where(eq(customers.id, id));

/** Days and periods of a filter, on the clock of the organisation. */
describe('days in a filter', { timeout: 240_000 }, () => {
  useTestDatabase();

  const t = useContacts();

  const zoned = (timezone: string) => t.owner().organizations.update({ timezone });

  beforeAll(async () => {
    await cameAt(t.contacts.saraa, '2020-01-01T00:00:00Z');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('start and end at midnight in the organisation’s time zone', async () => {
    await zoned('Asia/Ulaanbaatar');
    // The first moment of October there, and the last of December.
    await cameAt(t.contacts.bat, '2026-09-30T16:00:00Z');
    await cameAt(t.contacts.dorj, '2026-12-31T15:59:59Z');

    expect(await t.customersWhere(days('2026-10-01', '2026-12-31'))).toEqual(['Bat', 'Dorj']);
    expect(await t.customersWhere(days('2026-10-02', '2026-12-30'))).toEqual([]);
    expect(await t.customersWhere(rule(CREATED, 'eq', '2026-10-01'))).toEqual(['Bat']);
    expect(await t.customersWhere(rule(CREATED, 'lt', '2026-10-01'))).toEqual(['Saraa']);
    // The zone a rule names is the one its day starts in.
    expect(await t.customersWhere(days('2026-10-01', '2026-12-31', 'UTC'))).toEqual(['Dorj']);
    await expect(
      t.customersWhere(days('2026-10-01', '2026-12-31', 'Mars/Olympus')),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('follow the clocks through summer time', async () => {
    await zoned('Europe/London');
    // The clocks go forward on 29 March: that day starts at 00:00 UTC, the next at 23:00.
    await cameAt(t.contacts.bat, '2026-03-29T00:00:00Z');
    await cameAt(t.contacts.dorj, '2026-03-29T23:00:00Z');

    expect(await t.customersWhere(rule(CREATED, 'eq', '2026-03-29'))).toEqual(['Bat']);
    expect(await t.customersWhere(rule(CREATED, 'eq', '2026-03-30'))).toEqual(['Dorj']);
  });

  it('are those of the period now in a saved view, not of the day it was saved', async () => {
    await zoned('Asia/Ulaanbaatar');
    await cameAt(t.contacts.bat, '2020-01-01T00:00:00Z');
    await cameAt(t.contacts.saraa, '2026-11-15T00:00:00Z');
    await cameAt(t.contacts.dorj, '2026-12-15T00:00:00Z');

    const owner = t.owner();

    const view = await owner.views.create({
      name: 'Came this month',
      recordType: 'customer',
      filter: { ...days('2026-11-01', '2026-11-30'), period: 'this_month' },
    });

    expect(view.filter).toMatchObject({ period: 'this_month' });

    const matched = async (now: string) => {
      vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });

      const filter = view.filter ?? undefined;
      const found = filter && (await t.customersWhere(filter));
      const audience = await owner.broadcasts.audience({ channel: 'email', viewId: view.id });

      vi.useRealTimers();

      return { found, audience: audience.matched };
    };

    // Half past midnight on 1 December in Ulaanbaatar is still November in UTC.
    expect(await matched('2026-11-30T15:30:00Z')).toEqual({ found: ['Saraa'], audience: 1 });
    expect(await matched('2026-11-30T16:30:00Z')).toEqual({ found: ['Dorj'], audience: 1 });
  });

  it('count "in the last 7 days" as whole days, today and the six before', async () => {
    await zoned('Asia/Ulaanbaatar');
    await cameAt(t.contacts.saraa, '2020-01-01T00:00:00Z');
    await cameAt(t.contacts.bat, '2026-12-19T16:00:00Z');
    await cameAt(t.contacts.dorj, '2026-12-19T15:59:59Z');
    vi.useFakeTimers({ now: new Date('2026-12-26T10:00:00Z'), toFake: ['Date'] });

    expect(
      await t.customersWhere(rule(CREATED, 'within_last', { amount: 7, unit: 'days' })),
    ).toEqual(['Bat']);
  });

  it('are no level of groups: a from–to fits where a rule does', async () => {
    await zoned('UTC');
    await cameAt(t.contacts.bat, '2026-12-01T10:00:00Z');
    await cameAt(t.contacts.dorj, '2020-01-01T00:00:00Z');

    const nested = (inner: ConditionGroup, levels: number): ConditionGroup =>
      levels ? { match: 'all', rules: [nested(inner, levels - 1)] } : inner;

    expect(await t.customersWhere(nested(days('2026-12-01', '2026-12-31'), 4))).toEqual(['Bat']);
    await expect(
      t.customersWhere(nested(rule(CREATED, 'gte', '2026-12-01'), 4)),
    ).rejects.toMatchObject({ status: 400 });
  });
});
