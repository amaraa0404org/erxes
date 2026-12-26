import type { EmailMessage } from 'cloudflare:email';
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

/** An address on Postgres's network, behind the tunnel (`vpc_services`). */
export interface TunnelService {
  connect: (address: string) => TunnelConnection;
}

/** What wrangler.jsonc binds to core's Worker. */
export interface CoreEnv {
  CORE: { getByName: (name: string, options?: { locationHint?: string }) => Core };
  /** The region a core's first object starts in, e.g. `apac`: that of Postgres. */
  CORE_LOCATION?: string;
  /** This Worker itself, run in the city of `placement` (`askNearest`). */
  NEAR_POSTGRES: { fetch: (request: Request) => Promise<Response> };
  /** Which object has each role (`notePlace`): KV, which any city reads fast. */
  PLACES: {
    get: (home: string) => Promise<string | null>;
    put: (home: string, place: string, options: { expirationTtl: number }) => Promise<void>;
  };
  /** `src/compute/worker.ts`, in a Worker of its own. */
  RUNNER: { newUniqueId: () => WeakKey; get: (id: WeakKey) => ComputeRunner };
  /** Postgres itself. */
  POSTGRES: TunnelService;
  /** A transaction pooler in front of it, for the cores of organisations (deploy/README.md). */
  POOLER?: TunnelService;
  FILES: FileBucket;
  /** Cloudflare's email sending, for the domain `EMAIL_FROM` is on. */
  EMAIL: { send: (message: EmailMessage) => Promise<unknown> };
  /** The deploy this code came with. */
  VERSION: { id: string; timestamp: string };
  CORE_JWT_SECRET: string;
  CORE_SIGNING_KEY: string;
}
