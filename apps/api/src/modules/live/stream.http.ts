import { caller, entitlements, requestOrgId, users, withOrg } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { sessionLives } from '~/http/accountSession';
import { sessionClaims } from '~/http/auth';
import { hasEnded } from '~/http/endedSessions';
import { fail } from '~/http/errors';
import { membershipsOf } from '~/modules/personal/membership';
import { standingNow } from '~/modules/plans/standing';
import type { LiveSignal } from './hub';
import { type Listening, openEvents } from './openEvents';

/** The member the stream is for (an Express route: `ACCESS` doesn't check it). */
const listenerOf = () => {
  const who = caller();

  if (who.type === 'plugin') throw fail('MEMBERS_ONLY', 'Plugins cannot do this');

  if (who.type !== 'user') throw fail('UNAUTHORIZED', 'Sign in to continue');

  return { orgId: requestOrgId(), userId: who.userId };
};

type Member = ReturnType<typeof listenerOf>;

/** Passes on what the member may hear of a signal. */
const hear = (member: Member, signal: LiveSignal, tell: Listening) => {
  if (signal.o !== member.orgId) return;

  // A closed organisation refuses the next stream (`standingGuard`).
  if (signal.k === 'standing') tell.end();
  else if (signal.k === 'resync') tell.resync();
  else if (signal.k === 'topic') {
    if (!signal.u || signal.u.includes(member.userId)) tell.changed(signal.t);
  } else if (
    signal.k === 'typing' &&
    signal.w !== member.userId &&
    (!signal.u || signal.u.includes(member.userId))
  )
    tell.typing({
      channelId: signal.c,
      threadId: signal.t,
      userId: signal.w,
      at: signal.at.toISOString(),
    });
};

const endReason = async (req: Request, member: Member) => {
  if (req.personal) {
    // Renewed by the person's other requests, so there is no cookie to come back with.
    if (!(await sessionLives(req.personal))) return 'session-ended';

    const [membership] = await membershipsOf(req.personal.accountId, member.orgId);

    if (membership?.userId !== member.userId) return 'session-ended';
  } else if (!req.headers.authorization && !(await sessionClaims(req))) return 'reconnect';

  const [user] = await withOrg(member.orgId, (tx) =>
    tx
      .select({
        status: users.status,
        sessionVersion: users.sessionVersion,
        standing: standingNow(eq(entitlements.orgId, users.orgId)),
        signedOut: hasEnded(tx, req.sessionId ?? ''),
      })
      .from(users)
      .where(eq(users.id, member.userId))
      .limit(1),
  );

  if (user?.status !== 'active') return 'member-inactive';

  // Password changed, reset, signed out everywhere, or this session signed out.
  if (user.sessionVersion !== req.sessionVersion || user.signedOut) return 'session-ended';

  // Closed, and the signal didn't reach this server.
  return user.standing === 'active' ? null : 'reconnect';
};

/**
 * `GET /core/v1/stream`: what changes in the organisation, for the signed-in member (`openEvents`).
 * Plugins' topics come from `core_live_signal` / `POST /plugins/live` as `plugin:<name>:<topic>`.
 *
 * When the cookie the stream opened with expires, the stream just closes: the
 * browser reconnects with the cookie it has now, renewed if the member is active.
 */
export const streamRouter = Router();

streamRouter.get('/stream', (req, res) => {
  const member = listenerOf();

  openEvents(req, res, {
    key: `${member.orgId}:${member.userId}`,
    onSignal: (signal, tell) => hear(member, signal, tell),
    endReason: () => endReason(req, member),
  });
});
