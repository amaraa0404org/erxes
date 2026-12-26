import type { NextFunction, Request, Response } from 'express';

/**
 * A database error without the values of its query: they are what people typed (names, emails,
 * phones), and Postgres repeats them in `detail`. The query's text and the error's code stay.
 */
const withoutValues = (error: Error) => {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    if (!('query' in at) && !('detail' in at)) continue;

    const source = 'query' in at && at.cause instanceof Error ? at.cause : at;
    const safe = new Error(source.message.split('\nparams: ')[0]);

    safe.stack = source.stack?.replace(/\nparams: [^]*?(?=\n {4}at |$)/u, '');

    return Object.assign(safe, {
      code: 'code' in source ? source.code : undefined,
      query: 'query' in at ? at.query : undefined,
    });
  }

  return error;
};

/**
 * Hands what a handler threw to the request's log line (`pinoHttp` writes `res.err`), which would
 * otherwise say only "failed with status code 500". Express answers it as before.
 */
export const keepError = (
  error: Error,
  _req: Request,
  res: Response & { err?: Error },
  next: NextFunction,
) => {
  res.err = withoutValues(error);
  next(error);
};
