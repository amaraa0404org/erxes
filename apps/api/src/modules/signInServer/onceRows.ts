import { accountVerifications, newId, withSystem } from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { randomToken, sha256 } from '~/lib/crypto';

/**
 * Something kept for whoever holds a token nobody can guess, until it is taken or its time is up.
 * The database has only the token's hash.
 */
const nameOf = (kind: string, token: string) => `${kind}-${sha256(token)}`;

/** Keeps `value` and answers its token. */
export const keep = async (
  kind: string,
  value: unknown,
  seconds: number,
  token = randomToken(32),
) => {
  await withSystem(`keep a ${kind}`, (tx) =>
    tx.insert(accountVerifications).values({
      id: newId(),
      identifier: nameOf(kind, token),
      value: JSON.stringify(value),
      expiresAt: new Date(Date.now() + seconds * 1000),
    }),
  );

  return token;
};

const isLive = (kind: string, token: string) =>
  and(
    eq(accountVerifications.identifier, nameOf(kind, token)),
    sql`${accountVerifications.expiresAt} > now()`,
  );

/** What was kept for `token`, which works once; null when there is nothing. */
export const take = async <T>(kind: string, token: string, what: z.ZodType<T>) => {
  const [row] = await withSystem(`take a ${kind}`, (tx) =>
    tx
      .delete(accountVerifications)
      .where(isLive(kind, token))
      .returning({ value: accountVerifications.value }),
  );

  return row ? what.parse(JSON.parse(row.value)) : null;
};

/** What is kept for `token`, which stays; null when there is nothing. */
export const look = async <T>(kind: string, token: string, what: z.ZodType<T>) => {
  const [row] = await withSystem(`read a ${kind}`, (tx) =>
    tx
      .select({ value: accountVerifications.value })
      .from(accountVerifications)
      .where(isLive(kind, token))
      .limit(1),
  );

  return row ? what.parse(JSON.parse(row.value)) : null;
};
