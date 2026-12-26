import type { NextFunction, Request, Response } from 'express';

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
  res.err = error;
  next(error);
};
