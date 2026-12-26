import { env } from 'cloudflare:workers';

/**
 * The core with this name (`coreFor`). Cloudflare starts it near its first caller unless told where:
 * `CORE_LOCATION`, the region Postgres is in, as a request makes many calls to it.
 */
export const coreNamed = (name: string) =>
  env.CORE.getByName(name, env.CORE_LOCATION ? { locationHint: env.CORE_LOCATION } : {});
