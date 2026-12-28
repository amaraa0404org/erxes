/**
 * Puts `compute` and core live on Cloudflare (`wrangler.jsonc`):
 *   pnpm --filter @erxes/api worker:deploy [--secrets-file <file>] [--only-core]
 *
 * It ends well once the new core answers requests, its database too (`/core/health`). One that doesn't
 * in time goes back to the version before, and so does `compute`: the command says why and fails. When somebody else has deployed since, it changes nothing any more.
 * WORKER_EXTENSIONS names the module with this installation's extensions.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { experimental_readRawConfig } from 'wrangler';
import { z } from 'zod';
import { repeatWhile } from '~/lib/sequence';
import { FAILED_START } from '~/worker/failedStart';
import { runCli, say } from './cli';
import { liveVersion, requireHyperdrive, run } from './wrangler';

const { values } = parseArgs({
  options: {
    'secrets-file': { type: 'string' },
    'only-core': { type: 'boolean', default: false },
    config: { type: 'string', short: 'c', default: 'wrangler.jsonc' },
  },
});

/** A good core answers within seconds, and people get errors from one that doesn't. */
const LONGEST_MS = 60_000;

/**
 * Longer than a good core takes. Cloudflare counts listening to the log as a code update, when it
 * starts and when it stops: once `max_delay` is over, each core that ran then would start anew.
 */
const LISTEN_AFTER_MS = 20_000;

const ASK_EVERY_MS = 2000;

const COMPUTE = { name: 'erxes-compute', config: 'wrangler.compute.jsonc' };

const Config = z.object({ name: z.string(), vars: z.object({ APP_URL: z.url() }) });

const Health = z.object({ running: z.boolean(), version: z.string() });

const SourceMap = z.looseObject({ sourcesContent: z.unknown() });

/**
 * Builds core, and answers its file. The text of the sources is left out of its source map:
 * Cloudflare needs the map only to say where in them an error came from, and takes 60 MiB at most.
 * With the text core's is larger.
 */
const buildCore = (folder: string) => {
  const extensions = process.env.WORKER_EXTENSIONS;

  run('wrangler', [
    'deploy',
    '-c',
    values.config,
    '--dry-run',
    '--outdir',
    folder,
    ...(extensions ? ['--alias', `~/worker/extensions:${extensions}`] : []),
  ]);

  const file = join(folder, 'index.js');

  const { sourcesContent: _, ...map } = SourceMap.parse(
    JSON.parse(readFileSync(`${file}.map`, 'utf8')),
  );

  writeFileSync(`${file}.map`, JSON.stringify(map));

  return file;
};

/** Deploys, and answers which version that made. */
const deployCore = () => {
  const folder = mkdtempSync(join(tmpdir(), 'erxes-core-deploy-'));
  const output = join(folder, 'output.ndjson');
  const secrets = values['secrets-file'];

  try {
    run(
      'wrangler',
      [
        'deploy',
        buildCore(join(folder, 'built')),
        '-c',
        values.config,
        // It is built and minified already.
        '--no-bundle',
        '--minify=false',
        '--upload-source-maps',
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

  return { stop: () => tail.kill(), reasons: () => [...reasons] };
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

/** Whether the version works before the time is over, and what the log says when it is slow. */
const waitUntilWorks = async (name: string, address: string, version: string) => {
  const since = Date.now();
  const last: { works: boolean; log?: ReturnType<typeof listenForFailures> } = { works: false };

  try {
    await repeatWhile(LONGEST_MS / ASK_EVERY_MS, async () => {
      last.works = await works(address, version);

      const waited = Date.now() - since;

      if (last.works || waited > LONGEST_MS) return false;

      if (waited > LISTEN_AFTER_MS) last.log ??= listenForFailures(name);

      await sleep(ASK_EVERY_MS);

      return true;
    });
  } finally {
    last.log?.stop();
  }

  return { works: last.works, reasons: last.log?.reasons() ?? [] };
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

/** Deploys `compute` and core: both, or neither. */
const deployBoth = (name: string, before: string | null) => {
  if (values['only-core']) return { version: deployCore(), computeBefore: null };

  const computeBefore = liveVersion(COMPUTE.name);

  run('wrangler', ['deploy', '-c', COMPUTE.config]);

  try {
    return { version: deployCore(), computeBefore };
  } catch (error) {
    // Another core is live when somebody else deployed: `compute` is theirs then.
    if (computeBefore && liveVersion(name) === before) rollBack(COMPUTE.config, computeBefore);

    throw error;
  }
};

const main = async () => {
  const { name, vars } = Config.parse(
    experimental_readRawConfig({ config: values.config }).rawConfig,
  );

  requireHyperdrive(values.config);

  const before = liveVersion(name);
  const { version, computeBefore } = deployBoth(name, before);

  if (!before) {
    say(`Deployed for the first time. Once web is live, ask ${vars.APP_URL}/core/health.`);

    return;
  }

  say(`Waiting until ${version} works: ${vars.APP_URL}/core/health`);

  const core = await waitUntilWorks(name, vars.APP_URL, version);

  if (core.works) {
    say(`It works. The version before is ${before}.`);

    return;
  }

  const live = liveVersion(name);

  if (live !== version)
    throw new Error(
      `${version} did not work, and ${live ?? 'nothing'} is live since: nothing was put back.`,
    );

  rollBack(values.config, before);

  if (computeBefore) rollBack(COMPUTE.config, computeBefore);

  throw new Error(
    [
      `${version} did not work within ${LONGEST_MS / 1000} seconds: ${before} is live again.`,
      ...(core.reasons.length > 0 ? core.reasons : ['It logged no reason.']),
    ].join('\n  '),
  );
};

runCli(main);
