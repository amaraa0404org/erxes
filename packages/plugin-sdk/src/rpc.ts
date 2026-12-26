import { toORPCError } from '@orpc/client';
import type { Context } from '@orpc/server';
import { RPCHandler } from '@orpc/server/node';
import { BatchHandlerPlugin } from '@orpc/server/plugins';
import { READS_TOGETHER, RPC_PATH, TOGETHER_PATH } from './lib/readsTogether';

type RpcHandlerArgs<T extends Context> = ConstructorParameters<typeof RPCHandler<T>>;

/** The reads of one request, each at its own address beside the one they came to. */
const readsTogether = () =>
  new BatchHandlerPlugin({
    maxSize: READS_TOGETHER,
    mapRequestItem: (read, { request: { url, headers } }) => ({
      ...read,
      headers: { ...headers, ...read.headers },
      url: new URL(
        `${url.pathname.slice(0, -TOGETHER_PATH.length)}${read.url.pathname.slice(RPC_PATH.length)}${read.url.search}`,
        url,
      ),
    }),
  });

/** Where the calls of a shared request are logged: a pino logger. */
export interface CallLogger {
  info: (line: { call: string; status: number; responseTime: number }, message: string) => void;
}

/**
 * The plugin API's RPC routes, for its UI (`pluginLink`). It takes the reads the UI sends as one
 * request, each with its own answer. The request has one line in the log, so `logger` gets one for
 * each call in it.
 *
 *   const rpc = pluginRpcHandler(router, { logger, interceptors: [onError(logFailure)] });
 */
export const pluginRpcHandler = <T extends Context>(
  router: RpcHandlerArgs<T>[0],
  {
    logger,
    plugins = [],
    interceptors = [],
    ...options
  }: NonNullable<RpcHandlerArgs<T>[1]> & { logger: CallLogger },
) =>
  new RPCHandler(router, {
    ...options,
    plugins: [readsTogether(), ...plugins],
    interceptors: [
      async ({ request, ...call }) => {
        if (request.headers['x-orpc-batch'] === undefined) return call.next();

        const from = performance.now();

        const done = (status: number) =>
          logger.info(
            {
              call: request.url.pathname,
              status,
              responseTime: Math.round(performance.now() - from),
            },
            'call completed',
          );

        try {
          const result = await call.next();

          done(result.response?.status ?? 404);

          return result;
        } catch (error) {
          done(toORPCError(error).status);

          throw error;
        }
      },
      ...interceptors,
    ],
  });
