/**
 * Puts the sign-in server and its page live (`wrangler.sign-in.jsonc`):
 *   pnpm --filter @erxes/api worker:deploy:sign-in --secrets-file <file>
 *
 * The file is read as the server will read it before anything is built or sent: a server that
 * refuses its settings doesn't start, and nobody could sign in.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { signInEnv } from '~/envSignIn';
import { runCli } from './cli';
import { requireHyperdrive, run } from './wrangler';

const { values } = parseArgs({ options: { 'secrets-file': { type: 'string' } } });

const Secrets = z.object({ ...signInEnv, DATA_URL: z.string().min(1) });

const check = (file: string) => {
  const read = Secrets.safeParse(JSON.parse(readFileSync(file, 'utf8')));

  if (read.success) return;

  // The setting and what it must be, never what it is.
  const problems = read.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`);

  throw new Error(`Nothing was deployed. ${file} can't be used:\n  ${problems.join('\n  ')}`);
};

const CONFIG = 'wrangler.sign-in.jsonc';

const main = async () => {
  const given = values['secrets-file'];

  if (!given)
    throw new Error('Usage: pnpm --filter @erxes/api worker:deploy:sign-in --secrets-file <file>');

  // As typed where pnpm was started, which runs this in apps/api.
  const file = resolve(process.env.INIT_CWD ?? '.', given);

  check(file);
  requireHyperdrive(CONFIG);
  run('pnpm', ['--filter', '@erxes/web', 'build:sign-in']);
  run('wrangler', ['deploy', '-c', CONFIG, '--secrets-file', file]);
};

runCli(main);
