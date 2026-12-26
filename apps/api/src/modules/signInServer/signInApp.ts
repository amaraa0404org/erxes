import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { Logger } from 'pino';
import { publicPaths } from '~/http/access';
import { personOfCookie } from '~/http/accountSession';
import { isCrossSiteWrite } from '~/http/crossSite';
import { answerError, fail } from '~/http/errors';
import { createRateLimits } from '~/http/rateLimit';
import { requestContext } from '~/http/requestContext';
import { requestLogger } from '~/http/requestLogger';
import { serveRouter } from '~/http/serveRouter';
import { logger } from '~/logger';
import { signInMethodsRouter } from '~/modules/auth/signInMethods.http';
import { appsRouter } from './apps.http';
import { authorizeRouter } from './authorize.http';
import { pictureRouter } from './picture.http';
import { signInRouter } from './signInRouter';

/** Where passwords and codes are typed: as many tries an address gets as at erxes, counted together. */
const GUESSED_PATHS = [
  '/core/v1/personal/start',
  '/core/v1/personal/verify',
  '/core/v1/personal/introduce',
  '/core/v1/personal/confirm',
  '/core/v1/personal/passkey/sign-in',
  '/core/v1/auth/sign-in',
];

/** Nothing here is another site's to read, keep or show in a frame. */
const guardPages = (_req: Request, res: Response, next: NextFunction) => {
  res.set({
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  next();
};

/** The signed-in person of a call that needs one; a page of another site can't make any change. */
const authenticate =
  (publicOnes: Set<string>) => async (req: Request, _res: Response, next: NextFunction) => {
    if (isCrossSiteWrite(req)) throw fail('CROSS_SITE', 'Cross-site request blocked');

    if (!publicOnes.has(req.path)) {
      const person = await personOfCookie(req);

      if (!person) throw fail('UNAUTHORIZED', 'Sign in to continue');

      req.personal = person;
    }

    next();
  };

/**
 * The sign-in server (`SIGN_IN_FOR`): core's own sign-in, at an address of its own and with a
 * database role that reaches people's accounts and nothing else (docs/personal-accounts.md).
 */
export const createSignInApp = (log: Logger = logger): Express => {
  const app = express();
  const limit = createRateLimits();

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(requestLogger(log));
  app.use(requestContext);
  app.use(guardPages);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/core/v1', express.json({ limit: '16kb' }));
  app.use(GUESSED_PATHS, limit.signIn);
  app.use('/core/v1/personal/passkey/start', limit.signInMethod);
  app.use('/core/v1/sign-in', limit.signInMethod, signInMethodsRouter);
  app.use('/core/v1', authenticate(publicPaths()), serveRouter(signInRouter));

  app.use('/apps', limit.oauth, appsRouter);
  app.use(['/authorize', '/bridge', '/enter', '/home'], limit.signInMethod);
  app.use(authorizeRouter);
  app.use(pictureRouter);

  app.use(() => {
    throw fail('NOT_FOUND', 'No such route');
  });
  app.use(answerError);

  return app;
};
