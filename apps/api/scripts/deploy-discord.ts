/**
 * Puts the Worker live that keeps Discord's connections (`wrangler.discord.jsonc`). Deploy core
 * first, as it is bound to that:
 *   pnpm --filter @erxes/api worker:deploy:discord
 *
 * It has no secrets: core hands it the bots' tokens. The command ends well once core tells it who
 * listens (`/health`). One that doesn't in time goes back to the version before.
 */
import { runCli } from './cli';
import { deployHealthy } from './deployHealthy';
import { CORE, liveVersion } from './wrangler';

const main = async () => {
  if (!liveVersion(CORE))
    throw new Error(`Nothing was deployed. ${CORE} is not live: run worker:deploy first.`);

  await deployHealthy({
    name: 'erxes-discord',
    config: 'wrangler.discord.jsonc',
    does: 'follows who listens',
    ask: 'does core answer?',
  });
};

runCli(main);
