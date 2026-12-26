import { caller, readAsSystem, requestOrgId, users } from '@erxes/core-db';
import { inArray } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { sessionClaims } from '~/http/auth';
import { fail } from '~/http/errors';
import { membersOfPeople } from '~/modules/personal/openMembers';
import type { LiveSignal } from './hub';
import { type EndReason, streamsOf } from './listen';
import { openStream } from './openStream';
import { livingSessions, type Session } from './sessions';
import type { Listener, Listening, Stream } from './stream';

/** The member the stream is for (an Express route: `ACCESS` doesn't check it). */
const memberOf = () => {
  const who = caller();

  if (who.type === 'plugin') throw fail('MEMBERS_ONLY', 'Plugins cannot do this');

  if (who.type !== 'user') throw fail('UNAUTHORIZED', 'Sign in to continue');

  return { orgId: requestOrgId(), userId: who.userId };
};

type Member = ReturnType<typeof memberOf>;

interface MemberListener extends Listener, Member {
  sessionVersion: number | undefined;
  /** The session of the person they are, when their account's opened it. */
  session: Session | null;
  /** When the member's own cookie expires, when that opened it. */
  cookieEndsAt: Date | null;
}

/** Passes on what the member may hear of a signal. */
const hear = (member: Member, signal: LiveSignal, tell: Listening) => {
  if (signal.o !== member.orgId) return;

  if (signal.k === 'resync') tell.resync();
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

const keyOf = ({ orgId, userId }: Member) => `${orgId}:${userId}`;

const membersNow = async (userIds: string[]) => {
  const rows = await readAsSystem('live updates: members', (tx) =>
    tx
      .select({
        orgId: users.orgId,
        userId: users.id,
        status: users.status,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(inArray(users.id, userIds)),
  );

  return new Map(rows.map((row) => [keyOf(row), row]));
};

const recheck = async (streams: Stream<MemberListener>[]) => {
  const listeners = streams.map(({ listener }) => listener);
  const sessions = listeners.flatMap(({ session }) => session ?? []);

  const [members, living, theirs] = await Promise.all([
    membersNow(listeners.map(({ userId }) => userId)),
    livingSessions(sessions),
    membersOfPeople(sessions.map(({ accountId }) => accountId)),
  ]);

  const ofPeople = new Set(theirs.map((row) => `${row.accountId}:${keyOf(row)}`));

  const reasonOf = (listener: MemberListener): EndReason | null => {
    const { session, cookieEndsAt, sessionVersion } = listener;

    if (
      session &&
      !(living.has(session.sessionId) && ofPeople.has(`${session.accountId}:${keyOf(listener)}`))
    )
      return 'session-ended';

    if (cookieEndsAt && cookieEndsAt.getTime() <= Date.now()) return 'reconnect';

    const member = members.get(keyOf(listener));

    if (member?.status !== 'active') return 'member-inactive';

    // Password changed, reset, or signed out everywhere.
    return member.sessionVersion === sessionVersion ? null : 'session-ended';
  };

  const ends = new Map<Stream<MemberListener>, EndReason>();

  for (const stream of streams) {
    const reason = reasonOf(stream.listener);

    if (reason) ends.set(stream, reason);
  }

  return ends;
};

const memberStreams = streamsOf(recheck);

/** Keeps nothing of the request: a stream outlives it by hours. */
const listenerOf = (
  member: Member,
  opened: Omit<MemberListener, keyof Listener | keyof Member>,
) => ({
  ...member,
  ...opened,
  key: keyOf(member),
  onSignal: (signal: LiveSignal, tell: Listening) => hear(member, signal, tell),
});

const openedBy = async (req: Request) => {
  const { personal, sessionVersion } = req;

  if (personal) {
    const { accountId, sessionId, endsAt } = personal;

    return { sessionVersion, session: { accountId, sessionId, endsAt }, cookieEndsAt: null };
  }

  const claims = req.headers.authorization ? null : await sessionClaims(req);

  return { sessionVersion, session: null, cookieEndsAt: claims?.expiresAt ?? null };
};

/**
 * `GET /core/v1/stream`: what changes in the organisation, for the signed-in member (`openStream`).
 * Plugins' topics come from `core_live_signal` / `POST /plugins/live` as `plugin:<name>:<topic>`.
 *
 * When the cookie the stream opened with expires, the stream just closes: the
 * browser reconnects with the cookie it has now, renewed if the member is active.
 */
export const streamRouter = Router();

streamRouter.get('/stream', async (req, res) => {
  const listener = listenerOf(memberOf(), await openedBy(req));

  openStream(req, res, memberStreams, listener);
});
