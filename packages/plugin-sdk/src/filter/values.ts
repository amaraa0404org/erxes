import { ERRORS } from '@erxes/core-contract';
import { ORPCError } from '@orpc/client';
import { sql } from 'drizzle-orm';

/** A filter that doesn't fit its fields: core's 400 `INVALID_FILTER`. */
export const invalidFilter = (message: string) =>
  new ORPCError('INVALID_FILTER', { status: ERRORS.INVALID_FILTER.status, message });

/** A text array parameter (a JS array in a template becomes a list of parameters, not one array). */
export const textArray = (values: string[]) =>
  sql`array[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;

/** A LIKE pattern's text, where `%`, `_` and `\` match themselves. */
export const escapeLike = (value: string) => value.replace(/[\\%_]/g, (char) => `\\${char}`);

export const text = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number')
    throw invalidFilter('A text value is needed');

  return String(value);
};

export const list = (value: unknown) => {
  if (!Array.isArray(value) || !value.length) throw invalidFilter('Choose at least one value');

  return value.map(text);
};

export const number = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(value);

  if (!Number.isFinite(n)) throw invalidFilter('A number is needed');

  return n;
};
