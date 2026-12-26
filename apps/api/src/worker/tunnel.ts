import { config } from '~/config';
import { env } from 'cloudflare:workers';
import { TunnelSocket } from './tunnelSocket';

/** A connection to Postgres, which this Worker reaches through the tunnel beside it. */
export const postgres = () => {
  const { host } = new URL(config.data.url);

  return new TunnelSocket(() => env.POSTGRES.connect(host));
};
