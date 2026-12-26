import type { Extension } from '@erxes/extension';
import { SIGN_IN_PATH } from '@erxes/core-contract/workspacePaths';
import express, {
  type ErrorRequestHandler,
  type Request as Incoming,
  type RequestHandler,
  type Response as Answer,
  Router,
} from 'express';
import { ORPCError } from '@orpc/server';
import { authenticate } from '~/http/auth';
import { fail } from '~/http/errors';
import { standingGuard } from '~/modules/plans/plans.service';
import { extensions } from './extensions';
import { visitorOf } from './visitor';

const PREFIX = '/core/v1/x/';

/** The most a request to an extension may carry. */
const body = express.raw({ type: () => true, limit: '1mb' });

/** Core's own: an extension never sees what signs the person in, or how the request traveled. */
const WITHHELD = new Set([
  'cookie',
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'x-erxes-org',
]);

const notFound = () => fail('NOT_FOUND', 'No such route');

const extensionOf = (req: Incoming): Extension => {
  const extension = extensions().find((item) => item.name === req.params.extension);

  if (!extension) throw notFound();

  return extension;
};

/** The request as the extension gets it: its address starts after `prefix`. */
const requestOf = (req: Incoming, prefix: string) => {
  const url = new URL(
    `${req.protocol}://${req.get('host') ?? 'localhost'}${req.originalUrl.slice(prefix.length)}`,
  );

  const headers = new Headers();

  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string' && !WITHHELD.has(name)) headers.set(name, value);
  }

  return new Request(url, {
    method: req.method,
    headers,
    body: Buffer.isBuffer(req.body) && req.body.length ? new Uint8Array(req.body) : null,
  });
};

const send = async (res: Answer, response: Response) => {
  res.status(response.status);
  res.setHeaders(response.headers);
  res.end(Buffer.from(await response.arrayBuffer()));
};

/** `/core/v1/x/<name>/public/…`: anyone, whom the extension checks itself. */
const answerAnyone: RequestHandler = async (req, res) => {
  const { name, publicFetch } = extensionOf(req);

  if (!publicFetch) throw notFound();

  await send(res, await publicFetch(requestOf(req, `${PREFIX}${name}/public`)));
};

/** `/core/v1/x/<name>/…`: a signed-in browser, whom core names. */
const answerVisitor: RequestHandler = async (req, res) => {
  const { name, fetch } = extensionOf(req);

  if (!fetch) throw notFound();

  await send(res, await fetch(requestOf(req, `${PREFIX}${name}`), await visitorOf(req)));
};

/** A page someone opened at an extension's address, signed out: they sign in and come back to it. */
const signInFirst: ErrorRequestHandler = (error, req, res, next) => {
  const opened = req.method === 'GET' && req.get('sec-fetch-mode') === 'navigate';

  if (!opened || !(error instanceof ORPCError) || error.code !== 'UNAUTHORIZED') {
    next(error);

    return;
  }

  res.redirect(`${SIGN_IN_PATH}?next=${encodeURIComponent(req.originalUrl)}`);
};

/** Extensions' own addresses. A closed workspace still reaches them: to pay, or to ask why. */
export const extensionsRouter = (limit: RequestHandler | RequestHandler[]) => {
  const router = Router();

  router.all('/x/:extension/public{/*path}', limit, body, answerAnyone);
  router.all('/x/:extension{/*path}', authenticate, standingGuard, body, answerVisitor);
  router.use('/x/:extension', signInFirst);

  return router;
};
