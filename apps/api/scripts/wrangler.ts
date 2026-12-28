import { spawnSync } from 'node:child_process';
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
