import { expect, test as setup } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { coreClient, OWNER_STATE } from './fixtures';
import { OWNER } from './owner';

// `vp run dev:stack up` sends no email: it writes each one into its log.
const LOG = resolve(import.meta.dirname, '../.scratch/dev-stack/api.log');

const codes = async () =>
  [...(await readFile(LOG, 'utf8')).matchAll(/"(\d{6}) is your/g)].map(([, code]) => code ?? '');

// On a server many organisations share, the owner signs up as a person, who owns theirs.
const signUp = async (api: ReturnType<typeof coreClient>) => {
  const before = (await codes()).length;

  await api.personal.start({ email: OWNER.email });
  await expect.poll(async () => (await codes()).length).toBeGreaterThan(before);
  await api.personal.verify({
    email: OWNER.email,
    code: (await codes()).at(-1) ?? '',
    newPassword: OWNER.password,
  });
};

setup('the owner signs up', async ({ request, baseURL }) => {
  const api = coreClient(request, baseURL);

  // A rerun on the same local database signs in as the person it made before.
  await api.auth.signIn({ email: OWNER.email, password: OWNER.password }).catch(() => signUp(api));

  await request.storageState({ path: OWNER_STATE });
});
