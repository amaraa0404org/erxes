import { RPCLink } from '@orpc/client/fetch';
import { BatchLinkPlugin } from '@orpc/client/plugins';
import type { StandardLinkPlugin } from '@orpc/client/standard';
import { parseBatchResponse, toBatchRequest } from '@orpc/standard-server/batch';
import { OPERATION_CONTEXT_SYMBOL, type OperationContext } from '@orpc/tanstack-query';
import { READS_TOGETHER, RPC_PATH, TOGETHER_PATH } from './lib/readsTogether';

/** `fetchPlugin` puts the API's own address in its place. */
const API = `https://plugin.invalid${RPC_PATH}`;
const TOGETHER = `${API}${TOGETHER_PATH}`;

/** A streamed or live query answers bit by bit, which a shared request cannot carry. */
const isRead = (context: OperationContext) => {
  const type = context[OPERATION_CONTEXT_SYMBOL]?.type;

  return type === 'query' || type === 'infinite';
};

/** `BatchLinkPlugin` sends a read by itself to its own address: this sends it to the shared one. */
const readByItself: StandardLinkPlugin<OperationContext> = {
  // After `BatchLinkPlugin`, whose shared requests come by without a read's context.
  order: 6e6,
  init: (options) => {
    options.clientInterceptors ??= [];
    options.clientInterceptors.push(async (call) => {
      const { request, context } = call;

      if (!isRead(context) || request.body instanceof Blob || request.body instanceof FormData) {
        return call.next();
      }

      const { headers } = request;

      const response = await call.next({
        ...call,
        request: {
          ...toBatchRequest({
            method: 'POST',
            url: new URL(TOGETHER),
            headers: { ...headers, 'x-orpc-batch': 'streaming' },
            requests: [{ ...request, headers: {} }],
          }),
          signal: request.signal,
        },
      });

      // Anything else is a refusal of the whole request, which has its own reason.
      if (response.status !== 207) return response;

      for await (const { body, ...answer } of parseBatchResponse({
        ...response,
        body: await response.body(),
      })) {
        return { ...answer, body: () => Promise.resolve(body) };
      }

      throw new Error('The API sent no answer');
    });
  },
};

/**
 * The plugin UI's link to its API's RPC routes (`pluginRpcHandler`), over erxes-ui's `pluginFetch`.
 * What a page reads at the same moment goes as one request, and each answer is used as it comes:
 * ten calls at once make the host start more copies of the API, and one of them waits for that.
 * Every read goes to one address, so the browser asks once whether it may call it. Changes go
 * alone, each to its own address. The procedures in `alone` get a request of their own: long ones,
 * which would keep a connection from the others.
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
        url: TOGETHER,
        maxSize: READS_TOGETHER,
        groups: [
          {
            condition: ({ context, path }) => isRead(context) && !alone.includes(path.join('/')),
            context: {},
          },
        ],
      }),
      readByItself,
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
