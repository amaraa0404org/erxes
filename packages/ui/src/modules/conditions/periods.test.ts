import { describe, expect, it } from 'vite-plus/test';
import * as server from '../../../../plugin-sdk/src/filter/days';
import { todayIn } from '../../lib/format';
import type { TConditionGroup } from './conditions';
import { daysOfPeriod, lastDays, onDay, PERIODS, sentFilter, type TPeriod } from './periods';

const TAKEN = 'subject.createdAt';

const range = (from: string, to: string): TConditionGroup['rules'] => [
  { path: TAKEN, op: 'gte', value: from },
  { path: TAKEN, op: 'lte', value: to },
];

describe('the days of a period', () => {
  it.each<[TPeriod, string, string, string]>([
    ['today', '2026-12-26', '2026-12-26', '2026-12-26'],
    // Monday to Sunday, seen from the first day, the last, and over a year's end.
    ['this_week', '2026-12-21', '2026-12-21', '2026-12-27'],
    ['this_week', '2026-12-27', '2026-12-21', '2026-12-27'],
    ['this_week', '2026-12-31', '2026-12-28', '2027-01-03'],
    ['last_week', '2027-01-01', '2026-12-21', '2026-12-27'],
    ['this_month', '2028-02-29', '2028-02-01', '2028-02-29'],
    ['last_month', '2027-01-31', '2026-12-01', '2026-12-31'],
    ['last_month', '2027-03-31', '2027-02-01', '2027-02-28'],
    // Quarters end on 3/31, 6/30, 9/30 and 12/31.
    ['this_quarter', '2026-03-31', '2026-01-01', '2026-03-31'],
    ['this_quarter', '2026-04-01', '2026-04-01', '2026-06-30'],
    ['this_quarter', '2026-09-30', '2026-07-01', '2026-09-30'],
    ['this_quarter', '2026-12-31', '2026-10-01', '2026-12-31'],
    ['last_quarter', '2027-01-01', '2026-10-01', '2026-12-31'],
    ['last_quarter', '2026-12-31', '2026-07-01', '2026-09-30'],
    ['this_year', '2026-01-01', '2026-01-01', '2026-12-31'],
    ['last_year', '2028-12-31', '2027-01-01', '2027-12-31'],
  ])('%s on %s is %s to %s', (period, today, from, to) => {
    expect(daysOfPeriod(period, today)).toEqual({ from, to });
  });

  it.each([
    [7, 'days', '2026-12-26', '2026-12-20'],
    [1, 'days', '2026-12-26', '2026-12-26'],
    [30, 'days', '2027-01-05', '2026-12-07'],
    [2, 'weeks', '2026-12-26', '2026-12-13'],
    [1, 'months', '2026-12-26', '2026-11-27'],
    [1, 'months', '2027-03-31', '2027-03-01'],
  ] as const)('the last %i %s on %s start on %s', (amount, unit, today, from) => {
    expect(lastDays({ amount, unit }, today)).toEqual({ from, to: today });
  });

  it('are the same as the server’s, any day of four years', () => {
    const start = Date.UTC(2026, 0, 1);

    const days = Array.from({ length: 1461 }, (_, index) =>
      new Date(start + index * 86_400_000).toISOString().slice(0, 10),
    );

    const spans = [7, 30, 3, 1].flatMap((amount) =>
      (['days', 'weeks', 'months'] as const).map((unit) => ({ amount, unit })),
    );

    const seen = (from: Pick<typeof server, 'daysOfPeriod' | 'lastDays'>) =>
      days.map((day) => [
        PERIODS.map((period) => from.daysOfPeriod(period, day)),
        spans.map((span) => from.lastDays(span, day)),
      ]);

    expect(seen({ daysOfPeriod, lastDays })).toEqual(seen(server));
  });
});

describe('today', () => {
  it('is the workspace’s, wherever the person is', () => {
    const evening = new Date('2026-12-31T16:30:00Z');

    expect(todayIn('Asia/Ulaanbaatar', evening)).toBe('2027-01-01');
    expect(todayIn('America/New_York', evening)).toBe('2026-12-31');
    // Summer time: 23:30 UTC is half past midnight in London.
    expect(todayIn('Europe/London', new Date('2026-07-31T23:30:00Z'))).toBe('2026-08-01');
  });
});

describe('a filter with a period', () => {
  const lastMonth: TConditionGroup = {
    match: 'all',
    rules: range('2026-10-01', '2026-10-31'),
    period: 'last_month',
  };

  it('moves on from the day it was saved, in a group too, and stays a period', () => {
    const moved = { ...lastMonth, rules: range('2026-11-01', '2026-11-30') };
    const status = { path: 'subject.status', op: 'eq', value: 'open' } as const;

    expect(onDay(lastMonth, '2026-12-26')).toEqual(moved);
    expect(onDay({ match: 'any', rules: [status, lastMonth] }, '2026-12-26')).toEqual({
      match: 'any',
      rules: [status, moved],
    });
  });

  it('leaves as plain days with the workspace’s time zone, which any plugin’s API reads', () => {
    const zone = 'Asia/Ulaanbaatar';

    const filter: TConditionGroup = {
      match: 'all',
      rules: [
        lastMonth,
        { path: 'subject.dueAt', op: 'within_last', value: { amount: 7, unit: 'days' } },
        { path: 'subject.name', op: 'contains', value: 'Bat' },
      ],
    };

    expect(sentFilter(filter, { today: '2026-12-26', zone })).toEqual({
      match: 'all',
      rules: [
        { match: 'all', rules: range('2026-10-01', '2026-10-31').map((r) => ({ ...r, zone })) },
        { path: 'subject.dueAt', op: 'gte', value: '2026-12-20', zone },
        { path: 'subject.dueAt', op: 'lte', value: '2026-12-26', zone },
        { path: 'subject.name', op: 'contains', value: 'Bat' },
      ],
    });
  });

  it('keeps "or" an "or", and a measure of related records one rule', () => {
    const last = { op: 'within_last', value: { amount: 7, unit: 'days' } } as const;
    const measure = { path: 'subject.related.sales.deals.lastAt', ...last };

    expect(
      sentFilter(
        { match: 'any', rules: [{ path: TAKEN, ...last }, measure] },
        { today: '2026-12-26' },
      ),
    ).toEqual({
      match: 'any',
      rules: [{ match: 'all', rules: range('2026-12-20', '2026-12-26') }, measure],
    });
  });
});
