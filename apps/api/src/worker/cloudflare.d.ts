/** The part of Cloudflare's runtime core's Workers use, in the types Node's own go with. */

declare module 'cloudflare:workers' {
  import type { CoreEnv } from '~/worker/bindings';

  interface DurableObjectState {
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

  /** What another Worker's binding calls by the names of its methods. */
  export class WorkerEntrypoint {
    constructor(ctx: unknown, env: unknown);
    protected readonly env: CoreEnv;
  }

  /** Lets work go on after the answer. */
  export const waitUntil: (work: Promise<unknown>) => void;

  /** The Worker's bindings, as wrangler.jsonc names them. */
  export const env: CoreEnv;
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
}

/** Tells R2 how long the stream it gets is; fails when the stream isn't. */
declare class FixedLengthStream extends TransformStream<unknown, Uint8Array> {
  constructor(length: number);
}

declare module '*.wasm' {
  const compiled: WebAssembly.Module;
  export default compiled;
}
