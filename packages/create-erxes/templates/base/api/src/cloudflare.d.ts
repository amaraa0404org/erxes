// What worker.ts uses of the Workers runtime. `@cloudflare/workers-types` redeclares the globals
// Node's types already declare.
type ExecutionContext = { waitUntil: (work: Promise<unknown>) => void };

declare module 'cloudflare:node' {
  export const httpServerHandler: (options: { port: number }) => {
    fetch: (request: Request, env: unknown, context: ExecutionContext) => Promise<Response>;
  };
}

declare module 'cloudflare:workers' {
  export const env: { HYPERDRIVE: { connectionString: string } };
}
