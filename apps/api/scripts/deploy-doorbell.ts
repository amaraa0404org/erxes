/**
 * Puts the doorbell live (`wrangler.doorbell.jsonc`), which claims core's jobs. Deploy core first:
 *   pnpm --filter @erxes/api worker:deploy:doorbell [--secrets-file <file>]
 *
 * The file holds `DATA_URL` alone, and only the first deploy needs it. The command ends well once
 * the new doorbell claims jobs (`/health`). One that doesn't in time goes back to the version before.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ROLE_NAME } from '@erxes/core-db/databaseRole';
import { z } from 'zod';
import { runCli } from './cli';
import { deployHealthy } from './deployHealthy';
import { DOORBELL, liveVersion } from './wrangler';

const { values } = parseArgs({ options: { 'secrets-file': { type: 'string' } } });

/** Nothing else of core's: this Worker needs none of its keys. */
const Secrets = z.strictObject({
  DATA_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  DATA_ROLE: z.string().regex(ROLE_NAME).optional(),
});

/** The file, checked before anything is sent. */
const secretsFile = (given: string) => {
  // As typed where pnpm was started, which runs this in apps/api.
  const file = resolve(process.env.INIT_CWD ?? '.', given);

  if (Secrets.safeParse(JSON.parse(readFileSync(file, 'utf8'))).success) return file;

  throw new Error(
    `Nothing was deployed. ${file} must hold DATA_URL, DATA_ROLE only where the login is another role, and no other setting of core's.`,
  );
};

const main = async () => {
  const given = values['secrets-file'];
  const file = given && secretsFile(given);

  if (!file && !liveVersion(DOORBELL.name))
    throw new Error('Nothing was deployed. The first deploy needs --secrets-file <file>.');

  await deployHealthy({
    name: DOORBELL.name,
    config: DOORBELL.config,
    args: file ? ['--secrets-file', file] : [],
    does: 'claims jobs',
    ask: 'is core deployed, was it given DATA_URL, and does that log in to Postgres?',
  });
};

runCli(main);
