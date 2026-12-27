import { patternsIn } from '@erxes/core-contract/oldAddresses';
import { env } from 'cloudflare:workers';
import { pemKeysIn, secretsIn } from '~/lib/keyLists';
import { awakeCore } from './awakeCore';
import { answersCalls, coreNamed, deploysCore, isSettled } from './cores';
import { BACKGROUND, coreFor, type RouteSettings } from './route';

export { Core } from './core';

const SETTINGS: RouteSettings = {
  jwtSecrets: [env.CORE_JWT_SECRET, ...secretsIn(env.CORE_JWT_SECRETS_RETIRED)],
  signingKeys: [env.CORE_SIGNING_KEY, env.CORE_SIGNING_KEYS_RETIRED].flatMap(pemKeysIn),
  oldUrls: patternsIn(env.APP_URLS_RETIRED),
};

/**
 * `/core/health`: 503 once the deployed core has said nothing for three minutes. Few people would
 * notice at first, because the cores before it go on (`Core.fetch`). `running`: whether the version
 * that answers has taken over and answers people's calls. Once it has settled only the first is
 * asked: whoever watches this address would keep a public core awake.
 */
const health = async () => {
  const deploy = env.VERSION.timestamp;
  const { running, isHeard } = await deploysCore().deploys();
  const isRunning = running === deploy && (isSettled(deploy) || (await answersCalls(deploy)));

  return Response.json(
    { running: isRunning, version: env.VERSION.id },
    { status: isHeard ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  );
};

/**
 * Core on Cloudflare Workers. Each request goes to one of core's Durable Objects (`coreFor`), and
 * each of those is a server as `src/main.ts` starts one in Node. It has no address of its own:
 * web's Worker is bound to it (apps/web/wrangler.jsonc).
 */
export default {
  fetch: async (request: Request) => {
    if (new URL(request.url).pathname === '/core/health') return health();

    const core = await awakeCore(request, await coreFor(request, SETTINGS));

    return core.fetch(request);
  },
  /** Starts the background core after a crash or a deploy; its alarm keeps it running. */
  scheduled: () => coreNamed(BACKGROUND, env.VERSION.timestamp).wake(),
};
