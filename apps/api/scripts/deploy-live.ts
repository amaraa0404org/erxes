/**
 * Puts the Worker live that holds browsers' connections (`wrangler.live.jsonc`). Core first, then
 * the doorbell, as it is bound to both:
 *   pnpm --filter @erxes/api worker:deploy:live
 *
 * It has no address and no secrets, so nothing asks whether it works: Cloudflare refuses code that
 * can't load, and without it browsers poll. Every open connection ends and opens again.
 */
import { runCli, say } from './cli';
import { CORE, deploy, DOORBELL, LIVE, liveVersion } from './wrangler';

const NEEDS = [
  [CORE, 'worker:deploy'],
  [DOORBELL.name, 'worker:deploy:doorbell'],
] as const;

const main = async () => {
  for (const [name, command] of NEEDS)
    if (!liveVersion(name))
      throw new Error(`Nothing was deployed. ${name} is not live: run ${command} first.`);

  const before = liveVersion(LIVE.name);
  const { version } = deploy(['-c', LIVE.config]);

  say(`${version} is live.`);

  if (before) say(`To put the version before back: wrangler rollback ${before} -c ${LIVE.config}`);
};

runCli(main);
