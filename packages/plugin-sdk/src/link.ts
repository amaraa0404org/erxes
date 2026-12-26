import { RPCLink } from '@orpc/client/fetch';
import { BatchLinkPlugin } from '@orpc/client/plugins';
import { OPERATION_CONTEXT_SYMBOL, type OperationContext } from '@orpc/tanstack-query';
import { READS_TOGETHER, RPC_PATH, TOGETHER_PATH } from './lib/readsTogether';

/** `fetchPlugin` puts the API's own address in its place. */
const API = `https://plugin.invalid${RPC_PATH}`;

/**
 * The plugin UI's link to its API's RPC routes (`pluginRpcHandler`), over erxes-ui's `pluginFetch`.
 * What a page reads at the same moment goes as one request, and each answer is used as it comes:
 * ten calls at once make the host start more copies of the API, and one of them waits for that.
 * They share one address, so the browser asks once whether it may call it. Changes go alone, and
 * so do the procedures in `alone`: long ones, which would keep a connection from the others.
 *
 *   const link = pluginLink((path, init) => pluginFetch('sales', path, init), {
 *     alone: ['report/yearly'],
 *   });
 */
export const pluginLink = (
  fetchPlugin: (path: string, init: RequestInit) => Promise<Response>,
  { alone = [] }: { alone?: readonly string[] } = {},
) =>
  new RPCLink<OperationContext>({
    url: API,
    plugins: [
      new BatchLinkPlugin<OperationContext>({
        url: `${API}${TOGETHER_PATH}`,
        maxSize: READS_TOGETHER,
        groups: [
          {
            condition: ({ context, path }) => {
              const type = context[OPERATION_CONTEXT_SYMBOL]?.type;

              return type !== undefined && type !== 'mutation' && !alone.includes(path.join('/'));
            },
            context: {},
          },
        ],
      }),
    ],
    fetch: async (request) => {
      const { pathname, search } = new URL(request.url);

      return fetchPlugin(`${pathname.slice(1)}${search}`, {
        method: request.method,
        headers: request.headers,
        body: request.method === 'GET' ? undefined : await request.arrayBuffer(),
        signal: request.signal,
      });
    },
  });
