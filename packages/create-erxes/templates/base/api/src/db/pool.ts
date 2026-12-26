import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, type PoolClient, type PoolConfig } from 'pg';

/** A Worker holds six connections at once, and calls to core need one. */
const MAX_PER_REQUEST = 5;

type Connected = Parameters<Pool['connect']>[0];

const requests = new AsyncLocalStorage<Map<Pool, Pool>>();

/**
 * Postgres may close a connection somebody is using, and a pool listens only to idle ones. The next
 * query on it fails; without a listener, the error would also end the process.
 */
const outliveClosing = (pool: Pool) =>
  pool.on('connect', (client) => client.on('error', () => undefined));

/**
 * A `pg` pool that also works on Cloudflare Workers, where a request may not use a socket another
 * request opened. Inside `perRequest` each request connects through its own small pool, and
 * Hyperdrive keeps the real connections to Postgres. Elsewhere (tests, migrations, `pnpm dev:api`)
 * it is an ordinary pool.
 */
export class RequestPool extends Pool {
  readonly #config: PoolConfig;

  constructor(config: PoolConfig) {
    super(config);
    this.#config = config;
    outliveClosing(this);
  }

  /** The current request's pool, or null outside a Worker. */
  #own() {
    const pools = requests.getStore();

    if (!pools) return null;

    const open = pools.get(this);

    if (open) return open;

    const max = Math.min(this.#config.max ?? MAX_PER_REQUEST, MAX_PER_REQUEST);
    const own = new Pool({ ...this.#config, max });

    own.on('error', (error, client) => this.emit('error', error, client));
    outliveClosing(own);
    pools.set(this, own);

    return own;
  }

  /** `query` connects through this too. */
  override connect(): Promise<PoolClient>;
  override connect(callback: Connected): void;
  override connect(callback?: Connected) {
    const own = this.#own();

    if (own) return callback ? own.connect(callback) : own.connect();

    return callback ? super.connect(callback) : super.connect();
  }
}

/** Runs one Worker request with its own connections, which Cloudflare closes when it ends. */
export const perRequest = <T>(run: () => Promise<T>) => requests.run(new Map(), run);
