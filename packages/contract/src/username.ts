import { z } from 'zod';

export const USERNAME_MIN = 3;

export const USERNAME_MAX = 30;

/**
 * The name a person is found by, one of a kind on the whole server (`core_accounts.username`):
 * letters, digits, `_` and single dots inside, kept in lower case.
 */
export const Username = z
  .string()
  .trim()
  .toLowerCase()
  .min(USERNAME_MIN)
  .max(USERNAME_MAX)
  .regex(/^[a-z0-9_]+(?:\.[a-z0-9_]+)*$/, 'letters, digits, dot and underscore only');
