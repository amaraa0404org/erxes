/** The part of Cloudflare's runtime core's Workers use, in the types Node's own go with. */

declare module 'cloudflare:workers' {
  import type { CoreEnv } from '~/worker/bindings';

  export interface DurableObjectState {
    readonly id: { readonly name?: string };
    readonly storage: {
      get: <T>(key: string) => Promise<T | undefined>;
      put: (key: string, value: unknown) => Promise<void>;
      getAlarm: () => Promise<number | null>;
      setAlarm: (time: number) => Promise<void>;
      deleteAlarm: () => Promise<void>;
      /** The same storage, answered at once. */
      kv: {
        list: <T>(options: { prefix: string }) => Iterable<[string, T]>;
        put: (key: string, value: unknown) => void;
        delete: (key: string) => boolean;
      };
    };
    /** Holds a WebSocket under these tags, while the object sleeps too. */
    acceptWebSocket: <T>(socket: HeldWebSocket<T>, tags: string[]) => void;
    /** Those with this tag, or all. */
    getWebSockets: <T>(tag?: string) => HeldWebSocket<T>[];
    setWebSocketAutoResponse: (pair: WebSocketRequestResponsePair) => void;
    /** When Cloudflare last answered it so; null when it never did. */
    getWebSocketAutoResponseTimestamp: <T>(socket: HeldWebSocket<T>) => Date | null;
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

/** One end of a WebSocket in a Worker, with the value `T` that Cloudflare keeps for it. */
interface HeldWebSocket<T = unknown> extends EventTarget {
  readonly readyState: number;
  /** Takes the messages here, for one no object holds (`acceptWebSocket`). */
  accept: () => void;
  send: (message: string) => void;
  close: (code: number, reason?: string) => void;
  /** Has Cloudflare keep a value with it while its object sleeps. */
  serializeAttachment: (value: T) => void;
  deserializeAttachment: () => T;
}

/** Both ends of a new WebSocket. */
declare class WebSocketPair<T = unknown> {
  readonly 0: HeldWebSocket;
  readonly 1: HeldWebSocket<T>;
}

/** What Cloudflare answers to one message without starting the object. */
declare class WebSocketRequestResponsePair {
  constructor(request: string, response: string);
  readonly request: string;
  readonly response: string;
}

/** An answer that takes the browser's end of a WebSocket along. */
interface UpgradeInit extends ResponseInit {
  webSocket?: HeldWebSocket | null;
}

interface Response {
  readonly webSocket?: HeldWebSocket | null;
}

/** Tells R2 how long the stream it gets is; fails when the stream isn't. */
declare class FixedLengthStream extends TransformStream<unknown, Uint8Array> {
  constructor(length: number);
}

declare module '*.wasm' {
  const compiled: WebAssembly.Module;
  export default compiled;
}
