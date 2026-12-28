import type { Request, Response } from 'express';
import { config } from '~/config';
import { jwtSecrets } from '~/lib/coreKey';
import { sha256 } from '~/lib/crypto';
import { sessionCookieOptions } from './cookies';
import { memberCookie, type MemberSession, memberSessionsIn, sessionFor } from './memberCookies';
import { oldNameOf } from './oldAddress';
import { readCookies, SESSION_COOKIE } from './readCookies';

const sessionsIn = (req: Request) =>
  memberSessionsIn(readCookies(req.headers.cookie), jwtSecrets());

/** Its claims; one from before sessions had an id keeps the id its first token gives. */
const claimsOf = ({ claims, token }: MemberSession) => ({
  ...claims,
  sid: claims.sid ?? sha256(token),
});

/**
 * The member session of this browser a call works with (`sessionFor`). A server of one workspace
 * has a single one, whichever workspace a call names.
 */
export const memberSessionOf = async (req: Request, orgId?: string) => {
  const session = sessionFor(await sessionsIn(req), config.auth.multiOrg ? orgId : undefined);

  return session ? claimsOf(session) : null;
};

/** Every member session of this browser, one for each workspace. */
export const memberSessionsOf = async (req: Request) => {
  const sessions = await sessionsIn(req);
  const orgs = new Set(sessions.map(({ claims }) => claims.org));

  return [...orgs].flatMap((org) => {
    const session = sessionFor(sessions, org);

    return session ? [claimsOf(session)] : [];
  });
};

const clear = (req: Request, res: Response, cookie: string) =>
  res.clearCookie(cookie, { ...sessionCookieOptions(req), maxAge: undefined });

/** Takes these workspaces' member sessions off this browser. */
export const forgetMemberSessions = async (req: Request, res: Response, orgIds: string[]) => {
  const held = (await sessionsIn(req)).filter(({ claims }) => orgIds.includes(claims.org));

  held.forEach(({ cookie }) => clear(req, res, cookie));
};

/**
 * Most workspaces a browser is a member in side by side, the ones used last: a server takes 8 KB of
 * cookies (nginx's own limit), and each of these has some 400 bytes. A person's account opens all of
 * theirs with one.
 */
const SESSIONS_MAX = 10;

/**
 * Keeps a member's token on this browser: in its workspace's own cookie where one address serves
 * many, in place of an `erxes_session` from before they had one each. An address a workspace had
 * before serves that one alone.
 */
export const keepMemberSession = async (
  req: Request,
  res: Response,
  { orgId, token }: { orgId: string; token: string },
) => {
  const isShared = config.auth.multiOrg && !oldNameOf(req);

  if (isShared) {
    const held = await sessionsIn(req);
    const before = held.filter(({ claims }) => claims.org === orgId);

    const others = held
      .filter(({ claims }) => claims.org !== orgId)
      .toSorted((one, other) => other.claims.iat - one.claims.iat);

    [
      ...before.filter(({ cookie }) => cookie === SESSION_COOKIE),
      ...others.slice(SESSIONS_MAX - 1),
    ].forEach(({ cookie }) => clear(req, res, cookie));
  }

  res.cookie(isShared ? memberCookie(orgId) : SESSION_COOKIE, token, sessionCookieOptions(req));
};
