import type { LiveSignal } from './signals';
import type { Listening } from './stream';

export interface MemberGuest {
  kind: 'member';
  orgId: string;
  userId: string;
  /** Theirs when the stream opened: a new password or a sign-out everywhere raises it. */
  sessionVersion: number | null;
  /** The member's own session, which they may sign out of. */
  sessionId: string | null;
  /** When the member's own cookie expires, when that opened the stream. */
  cookieEndsAt: number | null;
  /** The session of the person they are, when their account's opened it. */
  personalSession: { accountId: string; sessionId: string } | null;
}

/** By workspace, who a person is in each one their session opens now. */
export type Members = Record<string, string>;

export interface PersonGuest {
  kind: 'person';
  accountId: string;
  /** SHA-256 of their address, which invitations name them by. */
  emailHash: string;
  sessionId: string;
  members: Members;
}

/**
 * Whom an open stream is for. A stream outlives its request by hours, so it keeps this and nothing
 * else: ids to ask again whether they may still listen, never a cookie or a token.
 */
export type Guest = MemberGuest | PersonGuest;

/** Whose stream it is: one member or person may have `maxStreamsPerUser` open. */
export const keyOf = (guest: Guest) =>
  guest.kind === 'member' ? `member:${guest.orgId}:${guest.userId}` : `person:${guest.accountId}`;

const hearAsMember = (
  { userId, orgId }: MemberGuest,
  signal: LiveSignal,
  tell: Listening,
  isPast: boolean,
) => {
  if (signal.o !== orgId) return;

  if (signal.k === 'resync') tell.resync();
  else if (signal.k === 'standing') {
    tell.resync();

    // A closed organisation refuses the next stream (`standingGuard`), and refused this one if it
    // was closed before.
    if (!isPast) tell.end();
  } else if (signal.k === 'topic') {
    if (!signal.u || signal.u.includes(userId)) tell.changed(signal.t);
  } else if (
    signal.k === 'typing' &&
    signal.w !== userId &&
    (!signal.u || signal.u.includes(userId))
  )
    tell.typing({
      channelId: signal.c,
      threadId: signal.t,
      userId: signal.w,
      at: signal.at.toISOString(),
    });
};

/** Answers whether their workspaces may be others now. */
const hearAsPerson = (person: PersonGuest, signal: LiveSignal, tell: Listening) => {
  if (signal.k === 'topic') {
    const member = person.members[signal.o];

    if (signal.t === 'inbox' && member && signal.u?.includes(member)) tell.changed('inbox');

    return false;
  }

  // One of theirs closed. One that opens they get within a minute (`recheck`).
  if (signal.k === 'standing') return person.members[signal.o] !== undefined;

  if (signal.k !== 'person' || (signal.a !== person.accountId && signal.e !== person.emailHash))
    return false;

  if (signal.t === 'invitations') tell.changed('invitations');

  return signal.t === 'workspaces';
};

/**
 * Tells a stream what its guest may hear of a signal. Answers whether a person's workspaces must be
 * read again (`recheck`) before the stream tells `workspaces`: it must know them too by then, or
 * their first notifications are missed. `isPast`: from before the stream opened, when they were read.
 */
export const hear = (guest: Guest, signal: LiveSignal, tell: Listening, isPast = false) => {
  if (guest.kind === 'member') {
    hearAsMember(guest, signal, tell, isPast);

    return false;
  }

  const isOther = hearAsPerson(guest, signal, tell);

  if (isOther && isPast) tell.changed('workspaces');

  return isOther && !isPast;
};
