import { setTimeout as sleep } from 'node:timers/promises';
import { repeatWhile } from '~/lib/sequence';
import { say } from './cli';
import { deploy, liveVersion, rollBack, works } from './wrangler';

/** It starts in seconds; one that can't reach what it needs tries again every few. */
const LONGEST_MS = 60_000;

const ASK_EVERY_MS = 2000;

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

interface Healthy {
  name: string;
  config: string;
  args?: string[];
  /** What it does once it works, as in "it claims jobs". */
  does: string;
  /** What to look at when its first deploy doesn't. */
  ask: string;
}

/**
 * Deploys a Worker with an address of its own, and ends well once it works (`/health`). One that
 * doesn't in time goes back to the version before.
 */
export const deployHealthy = async ({ name, config, args = [], does, ask }: Healthy) => {
  const before = liveVersion(name);
  const { version, targets } = deploy(['-c', config, ...args]);
  const home = targets.find((target) => target.startsWith('https://'));

  if (!home) throw new Error(`wrangler did not say where ${name} answers`);

  const health = new URL('/health', home);

  say(`Waiting until ${version} ${does}: ${health.href}`);

  if (await waitUntilWorks(health, version)) {
    say(before ? `It works. The version before is ${before}.` : 'It works.');

    return;
  }

  const problem = `${version} did not work within ${LONGEST_MS / 1000} seconds`;

  if (!before) throw new Error(`${problem}. It goes on trying: ${ask}`);

  const live = liveVersion(name);

  if (live !== version)
    throw new Error(`${problem}, and ${live ?? 'nothing'} is live since: nothing was put back.`);

  rollBack(config, before);

  throw new Error(`${problem}: ${before} is live again. Its log says why; ${ask}`);
};
