import type { IncomingMessage, ServerResponse } from 'node:http';
import { requestSerializers } from '@erxes/plugin-sdk/logger';
import type { Logger, SerializedRequest } from 'pino';
import { pinoHttp } from 'pino-http';
import { randomUUID } from '~/lib/crypto';
import { closedCodeOf } from './closedDoor';

const REQUEST_ID = /^[\w.:-]{8,100}$/;

/** The caller's `X-Request-Id` when it is a plain token, else a new one. Echoed on the response. */
const requestId = (req: IncomingMessage, res: ServerResponse) => {
  const incoming = req.headers['x-request-id'];
  const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();

  res.setHeader('x-request-id', id);

  return id;
};

/**
 * A signed file link, a published report's address or a webhook address is the permission
 * itself, so its token stays out of the logs.
 */
const SIGNED_LINK =
  /^(\/core\/v1\/(?:files\/signed\/|files\/pictures\/[^/?]+\/[^/?]+\/|artifacts\/|automations\/hooks\/[^/?]+\/|integrations\/hooks\/[^/?]+\/|integrations\/apps\/[^/?]+\/hook\/[^/?]+\/))[^/?]+/;

/**
 * One line per request when it ends, plus `req.log` for the route: a child
 * logger with `requestId`, and `orgId` and `actorId` once `authenticate`
 * resolved the caller. Load balancer probes are not logged.
 */
export const requestLogger = (log: Logger) =>
  pinoHttp({
    logger: log,
    genReqId: requestId,
    quietReqLogger: true,
    quietResLogger: true,
    customAttributeKeys: { reqId: 'requestId' },
    autoLogging: {
      ignore: (req) => req.url === '/health' || req.url === '/ready',
    },
    customLogLevel: (_req, res, error) => {
      if (error || (res.statusCode >= 500 && !closedCodeOf(res))) return 'error';

      return res.statusCode >= 400 ? 'warn' : 'info';
    },
    customErrorMessage: (_req, res) =>
      closedCodeOf(res) ? 'request completed' : 'request errored',
    serializers: {
      ...requestSerializers,
      // oRPC's logging plugin binds a `req` too, with `url` as a URL.
      req: (request: Omit<SerializedRequest, 'url'> & { url: string | URL }) => {
        const { url, ...line } = requestSerializers.req(request);

        return { ...line, url: url.replace(SIGNED_LINK, '$1[Redacted]') };
      },
    },
    customSuccessObject: (req, _res, line: Record<string, unknown>) => ({
      ...line,
      req,
    }),
    customErrorObject: (req, res, _error, { err, ...line }: Record<string, unknown>) => {
      const code = closedCodeOf(res);

      return { ...line, ...(code ? { code } : { err }), req };
    },
  });
