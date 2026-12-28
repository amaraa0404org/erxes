import { caller, requestOrgId } from '@erxes/core-db';
import { Router, type Request } from 'express';
import { sessionClaims } from '~/http/auth';
import { fail } from '~/http/errors';
import type { MemberGuest } from './guests';
import { openStream } from './openStream';

/** The member the stream is for (an Express route: `ACCESS` doesn't check it). */
const guestOf = async (req: Request): Promise<MemberGuest> => {
  const who = caller();

  if (who.type === 'plugin') throw fail('MEMBERS_ONLY', 'Plugins cannot do this');

  if (who.type !== 'user') throw fail('UNAUTHORIZED', 'Sign in to continue');

  const { personal, sessionId, sessionVersion } = req;
  const ownCookie = personal || req.headers.authorization ? null : await sessionClaims(req);

  return {
    kind: 'member',
    orgId: requestOrgId(),
    userId: who.userId,
    sessionVersion: sessionVersion ?? null,
    sessionId: personal ? null : (sessionId ?? null),
    cookieEndsAt: ownCookie?.expiresAt.getTime() ?? null,
    personalSession: personal
      ? { accountId: personal.accountId, sessionId: personal.sessionId }
      : null,
  };
};

/**
 * `GET /core/v1/stream`: what changes in the organisation, for the signed-in member (`openStream`).
 * Plugins' topics come from `core_live_signal` / `POST /plugins/live` as `plugin:<name>:<topic>`.
 *
 * When the cookie the stream opened with expires, the stream just closes: the
 * browser reconnects with the cookie it has now, renewed if the member is active.
 */
export const streamRouter = Router();

streamRouter.get('/stream', async (req, res) => openStream(req, res, await guestOf(req)));
