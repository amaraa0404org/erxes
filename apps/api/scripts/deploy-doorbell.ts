/**
 * Puts the doorbell live (`wrangler.doorbell.jsonc`), which claims core's jobs. Deploy core first:
 *   pnpm --filter @erxes/api worker:deploy:doorbell [--secrets-file <file>]
 *
 * The file holds `DATA_URL` alone, and only the first deploy needs it. The command ends well once
 * the new doorbell claims jobs (`/health`). One that doesn't in time goes back to the version before.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { ROLE_NAME } from '@erxes/core-db/databaseRole';
import { z } from 'zod';
import { repeatWhile } from '~/lib/sequence';
import { runCli, say } from './cli';
import { deploy, liveVersion, rollBack, works } from './wrangler';

const { values } = parseArgs({ options: { 'secrets-file': { type: 'string' } } });

const NAME = 'erxes-doorbell';

const CONFIG = 'wrangler.doorbell.jsonc';

/** It starts in seconds; one that lost Postgres or core tries again every 5. */
const LONGEST_MS = 60_000;

const ASK_EVERY_MS = 2000;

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

const waitUntilWorks = async (address: URL, version: string) => {
  const until = Date.now() + LONGEST_MS;
  const last = { works: false };

  await repeatWhile(LONGEST_MS / ASK_EVERY_MS, async () => {
    last.works = await works(address, version);

    if (last.works || Date.now() > until) return false;

    await sleep(ASK_EVERY_MS);

    return true;
  });

  return last.works;
};

const main = async () => {
  const given = values['secrets-file'];
  const file = given && secretsFile(given);
  const before = liveVersion(NAME);

  if (!before && !file)
    throw new Error('Nothing was deployed. The first deploy needs --secrets-file <file>.');

  const { version, targets } = deploy(['-c', CONFIG, ...(file ? ['--secrets-file', file] : [])]);
  const home = targets.find((target) => target.startsWith('https://'));

  if (!home) throw new Error('wrangler did not say where the doorbell answers');

  const health = new URL('/health', home);

  say(`Waiting until ${version} claims jobs: ${health.href}`);

  if (await waitUntilWorks(health, version)) {
    say(before ? `It works. The version before is ${before}.` : 'It works.');

    return;
  }

  const problem = `${version} claimed no jobs within ${LONGEST_MS / 1000} seconds`;

  if (!before)
    throw new Error(
      `${problem}. It goes on trying: is core deployed, and does DATA_URL log in to Postgres?`,
    );

  const live = liveVersion(NAME);

  if (live !== version)
    throw new Error(`${problem}, and ${live ?? 'nothing'} is live since: nothing was put back.`);

  rollBack(CONFIG, before);

  throw new Error(`${problem}: ${before} is live again. Its log says why.`);
};

runCli(main);
