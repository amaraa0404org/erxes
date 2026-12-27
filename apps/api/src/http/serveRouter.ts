import { CORE_API_PREFIX } from '@erxes/core-contract';
import { PAUSED_RETRY_AFTER } from '@erxes/plugin-sdk/standing';
import { CONTEXT_LOGGER_SYMBOL, LoggingHandlerPlugin } from '@orpc/experimental-pino';
import { OpenAPIHandler } from '@orpc/openapi/node';
import type { AnyContractRouter } from '@orpc/contract';
import { type Router, onError, ORPCError, ValidationError } from '@orpc/server';
import type { RequestHandler } from 'express';
import { answersClosed, closedDoorOf } from '~/http/closedDoor';
import { countAnswer, invalidInput } from '~/http/errors';
import { logger } from '~/logger';
import type { CoreContext } from '~/orpc';

/** Answers the calls of the contract's procedures `router` has; the rest go on. */
export const serveRouter = (router: Router<AnyContractRouter, CoreContext>): RequestHandler => {
  const handler = new OpenAPIHandler(router, {
    plugins: [
      // Procedures log through a child of `req.log` (see CoreContext), with the
      // request's id as `rpc.id`. The plugin logs what procedures throw; 4xx at
      // info (the hook in src/logger.ts).
      new LoggingHandlerPlugin({
        logger,
        generateId: ({ context }) => (typeof context.req?.id === 'string' ? context.req.id : ''),
      }),
    ],
    clientInterceptors: [
      onError((error, { context, path, signal }) => {
        // Not when the caller left before the answer.
        if (!signal?.aborted) countAnswer(error, path.join('.'));

        // A paused organisation (`requireOpenDoor`): when to ask again.
        if (closedDoorOf(error) === 'paused')
          context.res?.set('Retry-After', String(PAUSED_RETRY_AFTER));

        if (context.res) answersClosed(context.res, error);

        // Input that fails the contract: one stable code, with zod's issues.
        if (error instanceof ORPCError && error.cause instanceof ValidationError) {
          throw invalidInput(error.cause);
        }
      }),
    ],
  });

  return async (req, res, next) => {
    const { matched } = await handler.handle(req, res, {
      prefix: CORE_API_PREFIX,
      context: { req, res, [CONTEXT_LOGGER_SYMBOL]: req.log },
    });

    if (!matched) next();
  };
};
