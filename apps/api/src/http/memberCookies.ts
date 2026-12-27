import { type AccessClaims, verifyAccessToken } from './accessToken';
import { isSessionCookie, SESSION_COOKIE } from './readCookies';

/**
 * Members' sessions in a browser's cookies. Where one address serves many workspaces each has a
 * cookie of its own, so a browser may be one member here and another there, side by side, and a call
 * takes the cookie of the workspace it names. `erxes_session` alone is the only one a server of one
 * workspace has. No setting is needed here: the Worker's route reads them too.
 */
export const memberCookie = (orgId: string) => `${SESSION_COOKIE}_${orgId}`;

export interface MemberSession {
  cookie: string;
  token: string;
  claims: AccessClaims;
}

/** The member sessions these cookies hold that one of `secrets` signed, each in its own workspace's. */
export const memberSessionsIn = async (cookies: Record<string, string>, secrets: string[]) => {
  const found = await Promise.all(
    Object.entries(cookies)
      .filter(([cookie]) => isSessionCookie(cookie))
      .map(async ([cookie, token]): Promise<MemberSession[]> => {
        const claims = await verifyAccessToken(token, secrets);
        const isOwn = cookie === SESSION_COOKIE || cookie === memberCookie(claims?.org ?? '');

        return claims && isOwn ? [{ cookie, token, claims }] : [];
      }),
  );

  return found.flat();
};

/**
 * The session a call works with: the named workspace's, never another's. For a call that names
 * none, `erxes_session`, or the one used last.
 */
export const sessionFor = (sessions: MemberSession[], orgId?: string) => {
  if (!orgId) {
    const [last] = sessions.toSorted((one, other) => other.claims.iat - one.claims.iat);

    return sessions.find(({ cookie }) => cookie === SESSION_COOKIE) ?? last;
  }

  const theirs = sessions.filter(({ claims }) => claims.org === orgId);

  return theirs.find(({ cookie }) => cookie !== SESSION_COOKIE) ?? theirs[0];
};
