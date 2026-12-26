import type { RelativeAmount, TConditionGroup, TConditionRule } from './conditions';

/*
 * The periods a list's date filter offers, and what leaves for the list's API: plain days, which
 * every plugin's API takes, whatever the age of its SDK. Core's server has the same arithmetic
 * (`filter/days.ts` in `@erxes/plugin-sdk`) for the filters it keeps; `periods.test.ts` keeps the
 * two equal.
 */

/** The periods, in the order the menu lists them. */
export const PERIODS = [
  'today',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_quarter',
  'last_quarter',
  'this_year',
  'last_year',
] as const;

export type TPeriod = (typeof PERIODS)[number];

/** The first and last day (`yyyy-MM-dd`), both included. */
export type TDays = { from: string; to: string };

/** Each period's calendar unit, and how many of them ago it was. */
const UNITS = {
  today: ['day', 0],
  this_week: ['week', 0],
  last_week: ['week', 1],
  this_month: ['month', 0],
  last_month: ['month', 1],
  this_quarter: ['quarter', 0],
  last_quarter: ['quarter', 1],
  this_year: ['year', 0],
  last_year: ['year', 1],
} as const satisfies Record<TPeriod, readonly [unit: string, back: number]>;

/** `yyyy-MM-dd` of a calendar date; months and days past an end run on. */
const dayAt = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

const partsOf = (day: string) => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);

  return { year, month, date };
};

const shifted = (day: string, by: number) => {
  const { year, month, date } = partsOf(day);

  return dayAt(year, month, date + by);
};

/**
 * A period's first and last day, seen on `today` (`yyyy-MM-dd`).
 * It is the whole period, with the days still to come.
 */
export const daysOfPeriod = (period: TPeriod, today: string): TDays => {
  const [unit, back] = UNITS[period];
  const { year, month, date } = partsOf(today);
  // Weeks start on Monday, as the calendar's do.
  const weekday = (new Date(today).getUTCDay() + 6) % 7;

  const start = (ago: number) =>
    ({
      day: () => dayAt(year, month, date - ago),
      week: () => dayAt(year, month, date - weekday - 7 * ago),
      month: () => dayAt(year, month - ago, 1),
      quarter: () => dayAt(year, month - ((month - 1) % 3) - 3 * ago, 1),
      year: () => dayAt(year - ago, 1, 1),
    })[unit]();

  return { from: start(back), to: shifted(start(back - 1), -1) };
};

/**
 * The first and last day of "the last 7 days", seen on `today`.
 * They are today and the six before; "the last 3 months" start the day after today's date three
 * months ago.
 */
export const lastDays = ({ amount, unit }: RelativeAmount, today: string): TDays => {
  const count = Math.max(amount, 1);

  if (unit !== 'months')
    return { from: shifted(today, 1 - count * (unit === 'weeks' ? 7 : 1)), to: today };

  const { year, month, date } = partsOf(today);
  const lastOfMonth = partsOf(dayAt(year, month - count + 1, 0)).date;

  return { from: dayAt(year, month - count, Math.min(date, lastOfMonth) + 1), to: today };
};

const daysRules = (path: string, { from, to }: TDays): TConditionRule[] => [
  { path, op: 'gte', value: from },
  { path, op: 'lte', value: to },
];

/** The field a group keeps from one value to another; null when it says anything else. */
const rangePath = ({ match, rules }: TConditionGroup) => {
  const [from, to] = rules;

  return match === 'all' &&
    rules.length === 2 &&
    from &&
    to &&
    !('match' in from) &&
    !('match' in to) &&
    from.op === 'gte' &&
    to.op === 'lte' &&
    from.path === to.path
    ? from.path
    : null;
};

/** A filter with the days its periods are on `today`; they stay periods. */
export const onDay = (group: TConditionGroup, today: string): TConditionGroup => {
  const path = group.period && rangePath(group);

  if (path && group.period)
    return { ...group, rules: daysRules(path, daysOfPeriod(group.period, today)) };

  return {
    ...group,
    rules: group.rules.map((node) => ('match' in node ? onDay(node, today) : node)),
  };
};

const isDay = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

const isSpan = (value: unknown): value is RelativeAmount =>
  typeof value === 'object' && value !== null && 'amount' in value && 'unit' in value;

/** How many levels of groups an API with an older SDK reads. */
const LEVELS = 3;

/**
 * A filter as the list's API gets it: each period and "in the last …" as its first and last day,
 * and each day with the time zone it starts in, for the APIs that read `zone` (the others drop
 * it). A measure of related records keeps "in the last …", because its `where` belongs to one rule.
 */
export const sentFilter = (
  { match, rules }: TConditionGroup,
  { today, zone }: { today: string; zone?: string },
  level = 1,
): TConditionGroup => {
  const sent = (rule: TConditionRule): TConditionRule => ({
    ...rule,
    ...(rule.where && { where: sentFilter(rule.where, { today, zone }) }),
    ...(zone && isDay(rule.value) && { zone }),
  });

  return {
    match,
    rules: rules.flatMap((node) => {
      if ('match' in node) {
        const inner = sentFilter(node, { today, zone }, level + 1);

        return level >= LEVELS && match === 'all' && inner.match === 'all' ? inner.rules : [inner];
      }

      if (
        node.op !== 'within_last' ||
        node.path.startsWith('subject.related.') ||
        !isSpan(node.value)
      )
        return [sent(node)];

      const days = daysRules(node.path, lastDays(node.value, today)).map(sent);

      return match === 'all' ? days : [{ match: 'all' as const, rules: days }];
    }),
  };
};
