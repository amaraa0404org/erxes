import type { EmailMessage } from 'cloudflare:email';
import type { ComputeRunner } from '~/compute/bound';
import type { FileBucket } from '~/modules/files/r2Storage';
import type { Core } from './core';
import type { LiveRooms } from './live/rooms';

/** A TCP connection a Worker opened. */
export interface TunnelConnection {
  readonly opened: Promise<unknown>;
  readonly closed: Promise<void>;
  readonly readable: ReadableStream<Uint8Array>;
  readonly writable: WritableStream<Uint8Array>;
  close: () => Promise<void>;
}

/** An address on Postgres's network, behind the tunnel (`vpc_services`). */
export interface TunnelService {
  connect: (address: string) => TunnelConnection;
}

/** Cloudflare Hyperdrive: a pool of connections to Postgres, near it, that every request shares. */
export interface Hyperdrive {
  /** The address, login and database to connect with inside this Worker. */
  readonly connectionString: string;
  connect: () => TunnelConnection;
}

/** What wrangler.jsonc binds to core's Worker. */
export interface CoreEnv {
  CORE: { getByName: (name: string, options?: { locationHint?: string }) => Core };
  /** Where the background core starts, e.g. `apac`: the region nearest to Postgres. */
  CORE_LOCATION?: string;
  /** `src/compute/worker.ts`, in a Worker of its own. */
  RUNNER: { newUniqueId: () => WeakKey; get: (id: WeakKey) => ComputeRunner };
  /** The rooms browsers listen in (`./live`), in a Worker of their own. */
  LIVE: LiveRooms;
  /** Postgres for requests (deploy/README.md). Tests without one go through the tunnel. */
  HYPERDRIVE?: Hyperdrive;
  /** Postgres itself, for the background core: it listens, which no pooler passes on. */
  POSTGRES: TunnelService;
  /** A transaction pooler in front of it, for requests without `HYPERDRIVE`. */
  POOLER?: TunnelService;
  FILES: FileBucket;
  /** Cloudflare's email sending, for the domain `EMAIL_FROM` is on. */
  EMAIL: { send: (message: EmailMessage) => Promise<unknown> };
  /** Workers Analytics Engine: one point for each failure (`~/lib/failures`). */
  FAILURES?: { writeDataPoint: (point: { indexes: [string]; blobs: string[] }) => void };
  /** The deploy this code came with. */
  VERSION: { id: string; timestamp: string };
}
