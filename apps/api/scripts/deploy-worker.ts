/**
 * Puts `compute`, `live` and core live on Cloudflare (`wrangler.jsonc`):
 *   pnpm --filter @erxes/api worker:deploy [--secrets-file <file>] [--only-core]
 *
 * It ends well once the new core works (`/core/health`). One that doesn't in time goes back to the
 * version before, and so do the others: the command says why and fails. Until then the cores of the
 * version before answer. When somebody else has deployed since, it changes nothing any more.
 * WORKER_EXTENSIONS names the module with this installation's extensions.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { experimental_readRawConfig } from 'wrangler';
import { z } from 'zod';
import { repeatWhile } from '~/lib/sequence';
import { FAILED_START } from '~/worker/failedStart';
import { runCli, say } from './cli';
import { liveVersion, run } from './wrangler';

const { values } = parseArgs({
  options: {
    'secrets-file': { type: 'string' },
    'only-core': { type: 'boolean', default: false },
    config: { type: 'string', short: 'c', default: 'wrangler.jsonc' },
  },
});

/** Cron calls the new core within a minute; Cloudflare may start it on the old code once before. */
const LONGEST_MS = 150_000;

const ASK_EVERY_MS = 2000;

/** The Workers core is bound to. */
const BESIDE = [
  { name: 'erxes-compute', config: 'wrangler.compute.jsonc' },
  { name: 'erxes-live', config: 'wrangler.live.jsonc' },
];

const Config = z.object({ name: z.string(), vars: z.object({ APP_URL: z.url() }) });

const Health = z.object({ running: z.boolean(), version: z.string() });

/** Deploys, and answers which version that made. */
const deployCore = () => {
  const folder = mkdtempSync(join(tmpdir(), 'erxes-core-deploy-'));
  const output = join(folder, 'output.ndjson');
  const extensions = process.env.WORKER_EXTENSIONS;
  const secrets = values['secrets-file'];

  try {
    run(
      'wrangler',
      [
        'deploy',
        '-c',
        values.config,
        ...(extensions ? ['--alias', `~/worker/extensions:${extensions}`] : []),
        // As typed where pnpm was started, which runs this in apps/api.
        ...(secrets ? ['--secrets-file', resolve(process.env.INIT_CWD ?? '.', secrets)] : []),
      ],
      { WRANGLER_OUTPUT_FILE_PATH: output },
    );

    const Deployed = z.object({ type: z.literal('deploy'), version_id: z.string() });

    const [deployed] = readFileSync(output, 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap((line) => Deployed.safeParse(JSON.parse(line)).data ?? []);

    if (!deployed) throw new Error('wrangler did not say which version it deployed');

    return deployed.version_id;
  } finally {
    rmSync(folder, { recursive: true });
  }
};

const FailedStart = z.object({
  msg: z.literal(FAILED_START),
  err: z.object({ message: z.string() }),
});

/** Why a core could not start, when a line of the Worker's log says so. */
const reasonIn = (line: string) => {
  try {
    const logged: unknown = JSON.parse(line.slice(line.indexOf('{'), line.lastIndexOf('}') + 1));

    return FailedStart.safeParse(logged).data?.err.message;
  } catch {
    // Not one of our own lines.
    return undefined;
  }
};

/** Listens to the Worker's log for why a core can't start. */
const listenForFailures = (name: string) => {
  const reasons = new Set<string>();
  const args = ['tail', name, '--format', 'pretty', '--search', FAILED_START];
  const tail = spawn('wrangler', args, { stdio: ['ignore', 'pipe', 'ignore'] });
  let unread = '';

  tail.stdout.setEncoding('utf8').on('data', (text: string) => {
    const lines = `${unread}${text}`.split('\n');

    unread = lines.pop() ?? '';

    for (const line of lines) {
      const reason = reasonIn(line);

      if (reason) reasons.add(reason);
    }
  });
  // Without it the command only says less.
  tail.on('error', () => reasons.add('its log could not be read'));

  return {
    stop: () => {
      tail.kill();

      return [...reasons];
    },
  };
};

const works = async (address: string, version: string) => {
  try {
    const answer = await fetch(new URL('/core/health', address), {
      signal: AbortSignal.timeout(10_000),
    });

    const health = Health.safeParse(await answer.json());

    return health.success && health.data.running && health.data.version === version;
  } catch {
    // Not reached, or not core's answer: it doesn't work yet.
    return false;
  }
};

/** Whether the version works before the time is over. */
const waitUntilWorks = async (address: string, version: string) => {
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

/** With its settings file, so running cores get as long to end their work as after a deploy. */
const rollBack = (config: string, version: string) =>
  run('wrangler', [
    'rollback',
    version,
    '-c',
    config,
    '--yes',
    '--message',
    'the version after it did not work',
  ]);

/** Puts the Workers core is bound to back on the versions before. */
const putBack = (beside: { config: string; before: string | null }[]) => {
  for (const { config, before } of beside) if (before) rollBack(config, before);
};

/** Deploys core and the Workers it is bound to: all, or none. */
const deployAll = (name: string, before: string | null) => {
  const beside = values['only-core']
    ? []
    : BESIDE.map((worker) => ({ ...worker, before: liveVersion(worker.name) }));

  for (const { config } of beside) run('wrangler', ['deploy', '-c', config]);

  try {
    return { version: deployCore(), beside };
  } catch (error) {
    // Another core is live when somebody else deployed: the others are theirs then.
    if (liveVersion(name) === before) putBack(beside);

    throw error;
  }
};

const main = async () => {
  const { name, vars } = Config.parse(
    experimental_readRawConfig({ config: values.config }).rawConfig,
  );

  const before = liveVersion(name);
  const failures = before ? listenForFailures(name) : null;

  try {
    const { version, beside } = deployAll(name, before);

    if (!before) {
      say(`Deployed for the first time. Once web is live, ask ${vars.APP_URL}/core/health.`);

      return;
    }

    say(`Waiting until ${version} works: ${vars.APP_URL}/core/health`);

    if (await waitUntilWorks(vars.APP_URL, version)) {
      say(`It works. The version before is ${before}.`);

      return;
    }

    const reasons = failures?.stop() ?? [];
    const live = liveVersion(name);

    if (live !== version)
      throw new Error(
        `${version} did not work, and ${live ?? 'nothing'} is live since: nothing was put back.`,
      );

    rollBack(values.config, before);

    putBack(beside);

    throw new Error(
      [
        `${version} did not work within ${LONGEST_MS / 1000} seconds: ${before} is live again.`,
        ...(reasons.length > 0 ? reasons : ['It logged no reason.']),
      ].join('\n  '),
    );
  } finally {
    failures?.stop();
  }
};

runCli(main);
