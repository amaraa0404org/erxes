import { config } from '~/config';
import { env } from 'cloudflare:workers';
import type { TunnelService } from './bindings';
import { TunnelSocket } from './tunnelSocket';

const through = (service: TunnelService) =>
  new TunnelSocket(() => service.connect(new URL(config.data.url).host));

/** A connection to Postgres, which this Worker reaches through the tunnel beside it. */
export const postgres = () => through(env.POSTGRES);

/**
 * A connection that holds one of Postgres's only while a transaction runs, where the deployment
 * has a pooler; without one, `postgres`.
 */
export const pooled = () => through(env.POOLER ?? env.POSTGRES);
