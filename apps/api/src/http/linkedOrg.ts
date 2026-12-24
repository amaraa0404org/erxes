import type { Request } from 'express';
import { fail } from '~/http/errors';
import { memberOf } from '~/http/members';
import { type HomeSession, linkTo } from '~/modules/workspaces/links';

declare global {
  namespace Express {
    interface Request {
      /**
       * The browser session's own organisation and member, whichever organisation it acts in,
       * and the member's session version the cookie was signed at.
       */
      homeSession?: HomeSession & { sessionVersion: number };
    }
  }
}

export const workspaceUnavailable = () =>
  fail('WORKSPACE_UNAVAILABLE', 'This organisation is not available in this session');

/**
 * The organisation a request asks to act in: `X-Erxes-Org`, or `erxesOrg` in the query where a
 * header can't be set (EventSource, file links). Both, differing, or a repeated query: refused.
 */
export const requestedOrg = (req: Request) => {
  const query: unknown = req.query.erxesOrg;

  if (query !== undefined && typeof query !== 'string') throw workspaceUnavailable();

  const asked = [req.get('x-erxes-org'), query].flatMap((value) => value?.trim() || []);

  if (new Set(asked).size > 1) throw workspaceUnavailable();

  return asked[0];
};

/**
 * The member the session's person is in `orgId`, while the link holds and the member there is
 * active and signs in, with their own role there. Null for anything else.
 */
export const linkedMemberOf = async (home: HomeSession, orgId: string) => {
  const link = await linkTo(home, orgId);
  const member = link && (await memberOf(orgId, link.userId, link.sessionVersion));

  return member ? { member, sessionVersion: link.sessionVersion } : null;
};

/** Whether the request acts in a linked organisation, not the session's own. */
export const isLinkedRequest = (req: Request, orgId: string | null) =>
  Boolean(req.homeSession && req.homeSession.orgId !== orgId);
