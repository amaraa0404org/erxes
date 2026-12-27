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
  /** Where cores start, e.g. `apac`: the region nearest to Postgres. */
  CORE_LOCATION?: string;
  /** `src/compute/worker.ts`, in a Worker of its own. */
  RUNNER: { newUniqueId: () => WeakKey; get: (id: WeakKey) => ComputeRunner };
  /** Postgres itself. */
  POSTGRES: TunnelService;
  /** A transaction pooler in front of it, for the cores of organisations (deploy/README.md). */
  POOLER?: TunnelService;
  FILES: FileBucket;
  /** Cloudflare's email sending, for the domain `EMAIL_FROM` is on. */
  EMAIL: { send: (message: EmailMessage) => Promise<unknown> };
  /** Workers Analytics Engine: one point for each failure (`~/lib/failures`). */
  FAILURES?: { writeDataPoint: (point: { indexes: [string]; blobs: string[] }) => void };
  /** The deploy this code came with. */
  VERSION: { id: string; timestamp: string };
  /** Settings the Worker's own route reads too (`route.ts`). */
  CORE_JWT_SECRET: string;
  CORE_JWT_SECRETS_RETIRED?: string;
  CORE_SIGNING_KEY: string;
  CORE_SIGNING_KEYS_RETIRED?: string;
  APP_URLS_RETIRED?: string;
}
