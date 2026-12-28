import type { Request, Response } from 'express';
import { SignJWT } from 'jose';
import { newId } from '@erxes/core-db';
import { jwtSecrets } from '~/lib/coreKey';
import { sha256 } from '~/lib/crypto';
import { config } from '~/config';
import { type AccessClaims, AUDIENCE, verifyAccessToken } from '~/http/accessToken';
import { keepMemberSession } from '~/http/memberSessions';

/**
 * Member sign-in: an HS256 token in an HttpOnly cookie (`memberCookies.ts`). It lasts
 * `CORE_SESSION_HOURS` from the member's last request, renewed while they
 * work, and never longer than MAX_SESSION_SECONDS from the sign-in itself.
 * Core reads the member's status and session version on every request, so
 * renewing never outlives a sign-out, a password change or a disabled member.
 */

/** A cookie older than this is renewed on the next request: one Set-Cookie per quarter hour. */
export const RENEW_AFTER_SECONDS = 15 * 60;

/** However active the member is, they sign in again 30 days after they last did. */
export const MAX_SESSION_SECONDS = 30 * 24 * 60 * 60;

const accessSecret = () => new TextEncoder().encode(config.auth.jwtSecret);

const nowSeconds = () => Math.floor(Date.now() / 1000);

interface SignOptions {
  ttlSeconds?: number;
  sessionVersion?: number;
  sessionId?: string;
  /** Unix seconds of the sign-in this token continues; now for a new sign-in. */
  signedInAt?: number;
}

/** Core access token (HS256, core's own secret), never past MAX_SESSION_SECONDS from sign-in. */
export const signAccessToken = (userId: string, orgId: string, options: SignOptions = {}) => {
  const now = nowSeconds();
  const signedInAt = options.signedInAt ?? now;
  const ttl = options.ttlSeconds ?? config.auth.accessTokenTtlSeconds;

  return new SignJWT({
    typ: 'core_access',
    org: orgId,
    sv: options.sessionVersion ?? 1,
    sid: options.sessionId ?? newId(),
    auth_time: signedInAt,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(userId)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(Math.min(now + ttl, signedInAt + MAX_SESSION_SECONDS))
    .sign(accessSecret());
};

/** The claims of a valid member token; null for an expired, forged or foreign one. */
export const accessClaimsOf = async (token: string) => {
  const claims = await verifyAccessToken(token, jwtSecrets());

  // Continue an existing cookie under the same identifier through every renewal.
  return claims ? { ...claims, sid: claims.sid ?? sha256(token) } : null;
};

interface SessionOf {
  userId: string;
  orgId: string;
  sessionVersion: number;
  sessionId?: string;
  signedInAt?: number;
}

/** Signs the member in on this browser, or continues the sign-in `signedInAt` started. */
export const startSession = async (req: Request, res: Response, session: SessionOf) => {
  const token = await signAccessToken(session.userId, session.orgId, {
    ttlSeconds: config.auth.sessionHours * 60 * 60,
    sessionVersion: session.sessionVersion,
    sessionId: session.sessionId,
    signedInAt: session.signedInAt,
  });

  await keepMemberSession(req, res, { orgId: session.orgId, token });
};

/** Unix seconds when a sign-in ends for good, however often its cookie is renewed. */
export const signInEndsAt = (claims: AccessClaims) =>
  (claims.auth_time ?? claims.iat) + MAX_SESSION_SECONDS;

/**
 * Renews a session cookie a member is still using, so working members are
 * never signed out mid-task. A handler that sets the cookie itself (sign-out,
 * password change) does so later in the response, and the browser keeps that one.
 */
export const renewSession = async (req: Request, res: Response, claims: AccessClaims) => {
  const now = nowSeconds();

  if (now - claims.iat < RENEW_AFTER_SECONDS || now >= signInEndsAt(claims)) return;

  await startSession(req, res, {
    userId: claims.sub,
    orgId: claims.org,
    sessionVersion: claims.sv,
    sessionId: claims.sid,
    signedInAt: claims.auth_time ?? claims.iat,
  });
};
