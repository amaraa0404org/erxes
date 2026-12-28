/** The part of Cloudflare's runtime core's Workers use, in the types Node's own go with. */

declare module 'cloudflare:workers' {
  import type { CoreEnv } from '~/worker/bindings';

  export interface DurableObjectState {
    readonly id: { readonly name?: string };
    readonly storage: {
      get: <T>(key: string) => Promise<T | undefined>;
      put: (key: string, value: unknown) => Promise<void>;
      setAlarm: (time: number) => Promise<void>;
      deleteAlarm: () => Promise<void>;
    };
    /** Ends the object, and what it still runs. */
    abort: (reason?: string) => void;
  }

  export class DurableObject {
    constructor(ctx: DurableObjectState, env: unknown);
    fetch(request: Request): Promise<Response>;
    protected readonly ctx: DurableObjectState;
  }

  /** A class of a Worker's that another Worker is bound to: its methods are what that one calls. */
  export class WorkerEntrypoint {
    constructor(ctx: unknown, env: unknown);
    /** `abort` ends the call, as running out of memory or time does. */
    protected readonly ctx: { abort: (reason?: string) => void };
  }

  /** The Worker's bindings, as wrangler.jsonc names them. */
  export const env: CoreEnv;

  /** Has the Worker go on with it after its answer. */
  export function waitUntil(promise: Promise<unknown>): void;
}

declare module 'cloudflare:sockets' {
  import type { TunnelConnection } from '~/worker/bindings';

  export const connect: (address: string) => TunnelConnection;
}

declare module 'cloudflare:email' {
  /** A finished message for one address. */
  export class EmailMessage {
    constructor(from: string, to: string, raw: string);
    readonly from: string;
    readonly to: string;
  }
}

declare module 'cloudflare:node' {
  /** Hands a request to the `node:http` server listening on `port` in this Worker. */
  export const handleAsNodeRequest: (port: number, request: Request) => Promise<Response>;

  /** The same as a Worker's own handler. */
  export const httpServerHandler: (options: { port: number }) => {
    fetch: (request: Request, env: unknown, context: unknown) => Promise<Response>;
  };
}

/** Tells R2 how long the stream it gets is; fails when the stream isn't. */
declare class FixedLengthStream extends TransformStream<unknown, Uint8Array> {
  constructor(length: number);
}

declare module '*.wasm' {
  const compiled: WebAssembly.Module;
  export default compiled;
}
