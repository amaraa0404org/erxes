import { accounts, accountSessions, entitlements, readAsSystem, users } from '@erxes/core-db';
import { and, eq, gt, inArray } from 'drizzle-orm';
import { endedAmong } from '~/http/endedSessions';
import { MAX_SESSION_SECONDS } from '~/http/session';
import { membersOfPeople, openMembersOf } from '~/modules/personal/openMembers';
import { isOpen, standingNow } from '~/modules/plans/standing';
import type { Guest, MemberGuest, PersonGuest } from './guests';
import type { Checked } from './stream';

/** Which of these sessions of people's accounts still sign them in, and how they did, by id. */
const livingSessions = async (sessionIds: string[]) => {
  if (sessionIds.length === 0) return new Map<string, never>();

  const rows = await readAsSystem('live updates: sessions', (tx) =>
    tx
      .select({
        sessionId: accountSessions.id,
        accountId: accounts.id,
        email: accounts.email,
        method: accountSessions.method,
      })
      .from(accountSessions)
      .innerJoin(accounts, eq(accounts.id, accountSessions.accountId))
      .where(
        and(
          inArray(accountSessions.id, sessionIds),
          gt(accountSessions.expiresAt, new Date()),
          gt(accountSessions.createdAt, new Date(Date.now() - MAX_SESSION_SECONDS * 1000)),
        ),
      ),
  );

  return new Map(rows.map((row) => [row.sessionId, row]));
};

const nameOf = ({ orgId, userId }: { orgId: string; userId: string }) => `${orgId}:${userId}`;

const membersNow = async (userIds: string[]) => {
  const rows = await readAsSystem('live updates: members', (tx) =>
    tx
      .select({
        orgId: users.orgId,
        userId: users.id,
        status: users.status,
        sessionVersion: users.sessionVersion,
        standing: standingNow(eq(entitlements.orgId, users.orgId)),
      })
      .from(users)
      .where(inArray(users.id, userIds)),
  );

  return new Map(rows.map((row) => [nameOf(row), row]));
};

const recheckMembers = async (guests: MemberGuest[]): Promise<Checked[]> => {
  if (guests.length === 0) return [];

  const sessions = guests.flatMap(({ personalSession }) => personalSession ?? []);

  const [members, ended, living, theirs] = await Promise.all([
    membersNow(guests.map(({ userId }) => userId)),
    endedAmong(guests.flatMap(({ sessionId }) => sessionId ?? [])),
    livingSessions(sessions.map(({ sessionId }) => sessionId)),
    membersOfPeople([...new Set(sessions.map(({ accountId }) => accountId))]),
  ]);

  const ofPeople = new Set(theirs.map((row) => `${row.accountId}:${nameOf(row)}`));

  return guests.map((guest) => {
    const { personalSession, sessionId, cookieEndsAt } = guest;

    if (
      personalSession &&
      !(
        living.get(personalSession.sessionId)?.accountId === personalSession.accountId &&
        ofPeople.has(`${personalSession.accountId}:${nameOf(guest)}`)
      )
    )
      return { end: 'session-ended' };

    if (cookieEndsAt !== null && cookieEndsAt <= Date.now()) return { end: 'reconnect' };

    const member = members.get(nameOf(guest));

    if (member?.status !== 'active') return { end: 'member-inactive' };

    // Password changed, reset, signed out everywhere, or this session signed out.
    if (member.sessionVersion !== guest.sessionVersion || (sessionId && ended.has(sessionId)))
      return { end: 'session-ended' };

    // Closed, and the signal didn't reach this server.
    return isOpen(member.standing) ? {} : { end: 'reconnect' };
  });
};

const recheckPeople = async (guests: PersonGuest[]): Promise<Checked[]> => {
  const living = await livingSessions(guests.map(({ sessionId }) => sessionId));
  const people = [...living.values()];
  const members = await openMembersOf(people);
  const bySession = new Map(people.map(({ sessionId }, index) => [sessionId, members[index]]));

  return guests.map(({ sessionId, accountId }) => {
    const theirs =
      living.get(sessionId)?.accountId === accountId ? bySession.get(sessionId) : undefined;

    return theirs ? { members: theirs } : { end: 'session-ended' };
  });
};

/**
 * Whether these guests may still listen, and which workspaces a person has now, in their order. A
 * stream outlives requests, so this is asked every minute, about many of them together.
 */
export const recheck = async (guests: Guest[]): Promise<Checked[]> => {
  const [members, people] = await Promise.all([
    recheckMembers(guests.filter((guest) => guest.kind === 'member')),
    recheckPeople(guests.filter((guest) => guest.kind === 'person')),
  ]);

  const ofMembers = members.values();
  const ofPeople = people.values();

  return guests.map(({ kind }) => (kind === 'member' ? ofMembers : ofPeople).next().value ?? {});
};
