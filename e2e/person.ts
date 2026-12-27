import { expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { coreClient } from './fixtures';

// `vp run dev:stack up` sends no email: it writes each one into its log.
const LOG = resolve(import.meta.dirname, '../.scratch/dev-stack/api.log');

const codes = async () =>
  [...(await readFile(LOG, 'utf8')).matchAll(/"(\d{6}) is your/g)].map(([, code]) => code ?? '');

/** Signs a new person up, with the code sent to their email. */
export const signUp = async (
  api: ReturnType<typeof coreClient>,
  { email, password }: { email: string; password: string },
) => {
  const before = (await codes()).length;

  await api.personal.start({ email });
  await expect.poll(async () => (await codes()).length).toBeGreaterThan(before);
  await api.personal.verify({ email, code: (await codes()).at(-1) ?? '', newPassword: password });
};
