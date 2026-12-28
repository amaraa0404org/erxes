import type { DbOptions } from '@erxes/core-db';
import { env } from 'cloudflare:workers';
import { config } from '~/config';
import { logger } from '~/logger';
import type { TunnelService } from './bindings';
import { TunnelSocket } from './tunnelSocket';

const log = logger.child({ component: 'database' });

const through = (service: TunnelService) =>
  new TunnelSocket(() => service.connect(new URL(config.data.url).host));

/** A connection to Postgres, which this Worker reaches through the tunnel beside it. */
export const postgres = () => through(env.POSTGRES);

/** The settings of every connection. The tunnel and Hyperdrive encrypt the way to Postgres. */
const settings = (applicationName: string) => ({
  ...config.data,
  ssl: false,
  applicationName,
  onIdleError: (error: Error) => log.warn({ err: error }, 'idle database connection failed'),
});

/**
 * The background core's connections, straight to Postgres: for its agents, and beside them the one
 * that listens (`serverHub`).
 */
export const backgroundDb = (): DbOptions => ({
  ...settings('erxes-core'),
  stream: postgres,
  poolMax: 8,
});

/**
 * One job's connections: as a request's, and one straight to Postgres for a statement that takes
 * minutes (`withLongConnection`).
 */
export const jobDb = (): DbOptions => ({
  ...requestDb('erxes-jobs'),
  direct: { ...settings('erxes-jobs-long'), stream: postgres, poolMax: 1 },
});

/** One request's connections: Hyperdrive's, and only where none is bound through the tunnel. */
export const requestDb = (applicationName: string): DbOptions => {
  const { HYPERDRIVE, POOLER, POSTGRES } = env;

  if (!HYPERDRIVE)
    return { ...settings(applicationName), stream: () => through(POOLER ?? POSTGRES) };

  return {
    ...settings(applicationName),
    url: HYPERDRIVE.connectionString,
    stream: () => new TunnelSocket(() => HYPERDRIVE.connect()),
    hyperdrive: true,
  };
};
