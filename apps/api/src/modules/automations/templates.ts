import { valueAt } from './conditions';

const WHOLE = /^\{\{\s*([^{}]+?)\s*\}\}$/;
const PART = /\{\{\s*([^{}]+?)\s*\}\}/g;
const ALLOWED_ROOTS = new Set(['event', 'subject', 'steps', 'run']);

const ownValue = (context: Record<string, unknown>, path: string) =>
  ALLOWED_ROOTS.has(path.split('.')[0] ?? '') ? valueAt(context, path) : undefined;

export const REFERENCE = '->';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const referenceOf = (path: string) => {
  const [idPath = '', rest = ''] = path.split(REFERENCE);
  const [type = '', ...field] = rest.trim().split('.');

  return { idPath: idPath.trim(), type, field: field.join('.') };
};

export const referenceKey = (type: string, id: unknown) => `${type}:${String(id)}`;

export const lookup = (context: Record<string, unknown>, path: string) => {
  if (!path.includes(REFERENCE)) return ownValue(context, path);

  const { idPath, type, field } = referenceOf(path);

  const record: unknown =
    context.refs instanceof Map
      ? context.refs.get(referenceKey(type, ownValue(context, idPath)))
      : undefined;

  return isRecord(record) ? valueAt(record, field) : undefined;
};

/** Every path the placeholders in `value` name. */
export const pathsIn = (value: unknown): string[] => {
  if (typeof value === 'string')
    return [...value.matchAll(PART)].map((match) => (match[1] ?? '').split('|')[0]?.trim() ?? '');

  if (Array.isArray(value)) return value.flatMap(pathsIn);

  return value && typeof value === 'object' ? Object.values(value).flatMap(pathsIn) : [];
};

export const referencesIn = (value: unknown) =>
  pathsIn(value).filter((path) => path.includes(REFERENCE));

/** An amount of money in whole units: 1500, and as text shows it ("1,500", "12.50"). */
export interface Amount {
  value: number;
  text: string;
}

const isAmount = (value: unknown): value is Amount => isRecord(value) && 'text' in value;

/** The amount of money `path` names, when `loadAmounts` found one. */
const amountAt = (context: Record<string, unknown>, path: string) => {
  const amount: unknown = context.amounts instanceof Map ? context.amounts.get(path) : undefined;

  return isAmount(amount) ? amount : undefined;
};

/**
 * Where a placeholder gives an amount in whole units: `everywhere`, only inside `text` (a value
 * that is just the placeholder stays as erxes keeps it, in the smallest unit), or `nowhere`.
 */
export type WholeUnits = 'everywhere' | 'text' | 'nowhere';

/** `name: "arg"` or `name: 3` or `name`. */
const parseFilter = (raw: string) => {
  const match = /^([a-z_]+)\s*(?::\s*(?:"([^"]*)"|'([^']*)'|(-?\d+(?:\.\d+)?)))?$/.exec(raw.trim());

  const name = match?.[1];

  if (!match || !name) return null;

  return {
    name,
    arg: match[2] ?? match[3] ?? (match[4] !== undefined ? Number(match[4]) : undefined),
  };
};

const asDate = (value: unknown) => {
  const date = value instanceof Date ? value : new Date(String(value));

  return Number.isNaN(date.getTime()) ? null : date;
};

const pad = (value: number) => String(value).padStart(2, '0');

const formatDate = (date: Date, pattern: string) =>
  pattern
    .replace('YYYY', String(date.getUTCFullYear()))
    .replace('MM', pad(date.getUTCMonth() + 1))
    .replace('DD', pad(date.getUTCDate()))
    .replace('HH', pad(date.getUTCHours()))
    .replace('mm', pad(date.getUTCMinutes()));

/**
 * Filters a placeholder can apply, left to right. Only these: nothing is
 * ever evaluated as code.
 */
const FILTERS: Record<string, (value: unknown, arg: string | number | undefined) => unknown> = {
  default: (value, arg) =>
    value === undefined || value === null || value === '' ? (arg ?? '') : value,
  upper: (value) => (typeof value === 'string' ? value.toUpperCase() : value),
  lower: (value) => (typeof value === 'string' ? value.toLowerCase() : value),
  capitalize: (value) =>
    typeof value === 'string' && value ? value.charAt(0).toUpperCase() + value.slice(1) : value,
  trim: (value) => (typeof value === 'string' ? value.trim() : value),
  truncate: (value, arg) =>
    typeof value === 'string' && typeof arg === 'number' && value.length > arg
      ? `${value.slice(0, arg)}…`
      : value,
  number: (value) =>
    value === null || value === undefined || value === '' ? value : Number(value),
  round: (value, arg) => {
    const number = Number(value);
    const digits = typeof arg === 'number' ? arg : 0;

    return Number.isFinite(number) ? Number(number.toFixed(digits)) : value;
  },
  add_days: (value, arg) => {
    const date = asDate(value);

    return date ? new Date(date.getTime() + Number(arg ?? 0) * 86_400_000).toISOString() : value;
  },
  add_hours: (value, arg) => {
    const date = asDate(value);

    return date ? new Date(date.getTime() + Number(arg ?? 0) * 3_600_000).toISOString() : value;
  },
  date: (value, arg) => {
    const date = asDate(value);

    return date ? formatDate(date, typeof arg === 'string' ? arg : 'YYYY-MM-DD') : value;
  },
  join: (value, arg) =>
    Array.isArray(value) ? value.join(typeof arg === 'string' ? arg : ', ') : value,
  count: (value) =>
    Array.isArray(value) ? value.length : value === undefined || value === null ? 0 : 1,
  first: (value) => {
    if (!Array.isArray(value)) return value;

    const items: unknown[] = value;

    return items[0];
  },
  json: (value) => JSON.stringify(value),
};

/** `subject.firstName | default: "there" | upper` → its value. Unknown filters are a mistake, reported. */
const evaluateExpression = (
  expression: string,
  context: Record<string, unknown>,
  wholeUnits: boolean,
) => {
  const [path = '', ...filters] = expression.split('|');
  const name = path.trim();
  const amount = wholeUnits ? amountAt(context, name)?.value : undefined;

  // `now` is the moment the step runs.
  let value: unknown =
    name === 'now' ? new Date().toISOString() : (amount ?? lookup(context, name));

  for (const raw of filters) {
    const filter = parseFilter(raw);
    const apply = filter ? FILTERS[filter.name] : undefined;

    if (!filter || !apply) throw new Error(`Unknown filter "${raw.trim()}" in {{${expression}}}`);

    value = apply(value, filter.arg);
  }

  return value;
};

/** An amount as text shows it, unless a filter asks for something else (`number`: 1500). */
const amountText = (expression: string, context: Record<string, unknown>) => {
  const [path = '', ...filters] = expression.split('|');

  return filters.every((filter) => parseFilter(filter)?.name === 'default')
    ? amountAt(context, path.trim())?.text
    : undefined;
};

export const expressionText = (
  expression: string,
  context: Record<string, unknown>,
  wholeUnits = true,
) => {
  const amount = wholeUnits ? amountText(expression, context) : undefined;

  if (amount !== undefined) return amount;

  const found = evaluateExpression(expression, context, wholeUnits);

  if (found === undefined || found === null) return '';

  if (typeof found === 'string') return found;

  return typeof found === 'number' || typeof found === 'boolean'
    ? String(found)
    : JSON.stringify(found);
};

export const replaceExpressions = (value: string, fill: (expression: string) => string) =>
  value.replace(PART, (_match, expression: string) => fill(expression));

/**
 * Fills `{{path | filter}}` placeholders from the run's context. A string that
 * is only one placeholder becomes that value as it is (a number stays a
 * number, a list a list); inside text, values are written out; missing ones
 * are empty. Amounts of money (`loadAmounts`) are in whole units where `wholeUnits` says.
 */
export const render = (
  value: unknown,
  context: Record<string, unknown>,
  wholeUnits: WholeUnits = 'everywhere',
): unknown => {
  if (typeof value === 'string') {
    const whole = WHOLE.exec(value)?.[1];

    if (whole) return evaluateExpression(whole, context, wholeUnits === 'everywhere') ?? null;

    return replaceExpressions(value, (expression) =>
      expressionText(expression, context, wholeUnits !== 'nowhere'),
    );
  }

  if (Array.isArray(value)) return value.map((item) => render(item, context, wholeUnits));

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, render(item, context, wholeUnits)]),
    );
  }

  return value;
};
