import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { experimental_readRawConfig } from 'wrangler';
import { z } from 'zod';

/** How core's Workers are built: its packages' builds for Workers, else Node's. */
const BUILD = {
  WRANGLER_BUILD_CONDITIONS: 'workerd,worker,node',
  WRANGLER_BUILD_PLATFORM: 'node',
};

/** Runs a command where the person sees it, and throws when it fails. */
export const run = (command: string, args: string[], env: Record<string, string> = {}) => {
  const { status, error } = spawnSync(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ...BUILD, ...env },
  });

  if (error) throw error;

  if (status !== 0) throw new Error(`${command} ${args[0] ?? ''} failed`);
};

const Deployed = z.object({
  type: z.literal('deploy'),
  version_id: z.string(),
  /** The addresses it answers at, and its cron schedules. */
  targets: z.array(z.string()).default([]),
});

/** Runs `wrangler deploy` with `args`, and answers which version that made and where it answers. */
export const deploy = (args: string[]) => {
  const folder = mkdtempSync(join(tmpdir(), 'erxes-deploy-'));
  const output = join(folder, 'output.ndjson');

  try {
    run('wrangler', ['deploy', ...args], { WRANGLER_OUTPUT_FILE_PATH: output });

    const [deployed] = readFileSync(output, 'utf8')
      .split('\n')
      .filter(Boolean)
      .flatMap((line) => Deployed.safeParse(JSON.parse(line)).data ?? []);

    if (!deployed) throw new Error('wrangler did not say which version it deployed');

    return { version: deployed.version_id, targets: deployed.targets };
  } finally {
    rmSync(folder, { recursive: true });
  }
};

/** Puts a version back, with its settings file: running objects get the time that gives them. */
export const rollBack = (config: string, version: string) =>
  run('wrangler', [
    'rollback',
    version,
    '-c',
    config,
    '--yes',
    '--message',
    'the version after it did not work',
  ]);

const Health = z.object({ running: z.boolean(), version: z.string() });

/** Whether `address` says that this version runs. */
export const works = async (address: URL, version: string) => {
  try {
    const answer = await fetch(address, { signal: AbortSignal.timeout(10_000) });
    const health = Health.safeParse(await answer.json());

    return health.success && health.data.running && health.data.version === version;
  } catch {
    // Not reached, or not the Worker's answer: it doesn't work yet.
    return false;
  }
};

const WithHyperdrive = z.object({
  hyperdrive: z.tuple([z.object({ id: z.string().regex(/^[0-9a-f]{32}$/) })]),
});

/** Throws unless the Worker's settings name the Hyperdrive its requests reach Postgres through. */
export const requireHyperdrive = (config: string) => {
  if (WithHyperdrive.safeParse(experimental_readRawConfig({ config }).rawConfig).success) return;

  throw new Error(
    `Nothing was deployed. Put the id of a Hyperdrive in ${config}: deploy/README.md says how to make one.`,
  );
};

/** Core's own Worker. */
export const CORE = 'erxes-core';

/**
 * The Workers core is bound to, and they to core. `firstConfig` is for their very first deploy, bound
 * to nothing: core can only be bound to them after.
 */
export const LIVE = {
  name: 'erxes-live',
  config: 'wrangler.live.jsonc',
  firstConfig: 'wrangler.live-first.jsonc',
};

export const DOORBELL = {
  name: 'erxes-doorbell',
  config: 'wrangler.doorbell.jsonc',
  firstConfig: 'wrangler.doorbell-first.jsonc',
};

/** Cloudflare's code for a Worker that was never deployed. */
const NO_WORKER = 'code: 10007';

const Deployment = z.object({
  versions: z.array(z.object({ version_id: z.string(), percentage: z.number() })),
});

/** The version of a Worker that is live; null when it was never deployed. */
export const liveVersion = (name: string) => {
  const { status, stdout, stderr, error } = spawnSync(
    'wrangler',
    ['deployments', 'status', '--name', name, '--json'],
    { encoding: 'utf8' },
  );

  if (error) throw error;

  if (status !== 0) {
    if (`${stdout}${stderr}`.includes(NO_WORKER)) return null;

    throw new Error(`Which version of ${name} is live can't be read.\n${stderr}`);
  }

  const { versions } = Deployment.parse(JSON.parse(stdout));

  return versions.toSorted((a, b) => b.percentage - a.percentage)[0]?.version_id ?? null;
};
