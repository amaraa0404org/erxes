import type { CookieOptions, Request } from 'express';
import { config } from '~/config';

export const sessionCookieOptions = (req: Request): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: req.secure,
  path: '/',
  maxAge: config.auth.sessionHours * 60 * 60 * 1000,
});
