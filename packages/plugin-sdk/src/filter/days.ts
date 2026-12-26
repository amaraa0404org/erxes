import { type ConditionGroup, type ConditionRule, RelativeAmount } from '@erxes/core-contract';

/*
 * Periods ("this quarter") and spans ("the last 30 days") of a list's filter as days. erxes-ui
 * has the same arithmetic in its `periods.ts` for what the list shows; its `periods.test.ts`
 * keeps the two equal.
 */

/** One of the periods a list's date filter offers. */
export type ListPeriod = NonNullable<ConditionGroup['period']>;

/** The first and last day (`yyyy-MM-dd`), both included. */
export interface Days {
  from: string;
  to: string;
}

const PERIODS = {
  today: ['day', 0],
  this_week: ['week', 0],
  last_week: ['week', 1],
  this_month: ['month', 0],
  last_month: ['month', 1],
  this_quarter: ['quarter', 0],
  last_quarter: ['quarter', 1],
  this_year: ['year', 0],
  last_year: ['year', 1],
} as const satisfies Record<ListPeriod, readonly [unit: string, back: number]>;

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

/** The day it is in a time zone. */
const todayIn = (timeZone: string, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);

/** A period's days, seen on `today`: the whole of it, with the days still to come. */
export const daysOfPeriod = (period: ListPeriod, today: string): Days => {
  const [unit, back] = PERIODS[period];
  const { year, month, date } = partsOf(today);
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

/** "The last 7 days": today and the six before; "the last 3 months" start a day after this day then. */
export const lastDays = ({ amount, unit }: RelativeAmount, today: string): Days => {
  const count = Math.max(amount, 1);

  if (unit !== 'months')
    return { from: shifted(today, 1 - count * (unit === 'weeks' ? 7 : 1)), to: today };

  const { year, month, date } = partsOf(today);
  const lastOfMonth = partsOf(dayAt(year, month - count + 1, 0)).date;

  return { from: dayAt(year, month - count, Math.min(date, lastOfMonth) + 1), to: today };
};

/** From one day to another on a field, as the list's filter bar writes it. */
const between = (path: string, { from, to }: Days): ConditionRule[] => [
  { path, op: 'gte', value: from },
  { path, op: 'lte', value: to },
];

/** The field a group keeps between two values; null when it says anything else. */
export const rangePath = ({ match, rules }: ConditionGroup) => {
  const [from, to] = rules;

  return match === 'all' &&
    rules.length === 2 &&
    from &&
    to &&
    'op' in from &&
    'op' in to &&
    from.op === 'gte' &&
    to.op === 'lte' &&
    from.path === to.path
    ? from.path
    : null;
};

const ruleOn = (rule: ConditionRule, today: string): ConditionRule | ConditionGroup => {
  if (rule.where) return { ...rule, where: filterOn(rule.where, today) };

  // A measure of related records keeps its one rule: its `where` can't be split over two.
  if (rule.op !== 'within_last' || rule.path.startsWith('subject.related.')) return rule;

  const span = RelativeAmount.safeParse(rule.value);

  return span.success
    ? { match: 'all', rules: between(rule.path, lastDays(span.data, today)) }
    : rule;
};

/** A list's filter with its periods and "in the last …" as the days they are on `today`. */
const filterOn = (group: ConditionGroup, today: string): ConditionGroup => {
  const path = group.period && rangePath(group);

  return path && group.period
    ? { ...group, rules: between(path, daysOfPeriod(group.period, today)) }
    : {
        ...group,
        rules: group.rules.map((node) =>
          'match' in node ? filterOn(node, today) : ruleOn(node, today),
        ),
      };
};

/** A list's filter as the days it is now in a time zone; as it is without one. */
export const filterToday = (group: ConditionGroup, timeZone: string | undefined): ConditionGroup =>
  timeZone ? filterOn(group, todayIn(timeZone)) : group;
