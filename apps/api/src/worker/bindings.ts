import type { ComputeRunner } from '~/compute/bound';
import type { FileBucket } from '~/modules/files/r2Storage';
import type { Core } from './core';

/** A TCP connection a Worker opened. */
export interface TunnelConnection {
  readonly opened: Promise<unknown>;
  readonly closed: Promise<void>;
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  close: () => Promise<void>;
}

/** What wrangler.jsonc binds to core's Worker. */
export interface CoreEnv {
  CORE: { getByName: (name: string) => Core };
  /** `src/compute/worker.ts`, in a Worker of its own. */
  RUNNER: { newUniqueId: () => WeakKey; get: (id: WeakKey) => ComputeRunner };
  /** Postgres, through the tunnel beside it. */
  POSTGRES: { connect: (address: string) => TunnelConnection };
  FILES: FileBucket;
  CORE_JWT_SECRET: string;
}
