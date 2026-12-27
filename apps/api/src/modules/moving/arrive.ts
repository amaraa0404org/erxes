import type { Request, Response } from 'express';
import { endAccountSession, personOfCookie } from '~/http/accountSession';
import { memberSessions } from '~/http/auth';
import { endForGood } from '~/http/endedSessions';
import { memberOf } from '~/http/members';
import { forgetMemberSessions } from '~/http/memberSessions';
import { MAX_SESSION_SECONDS, startSession } from '~/http/session';
import { accessible } from '~/modules/personal/membership';
import { whoLeft } from './left';
import { type Moving, readTicket, spend } from './ticket';

/** Who works in the workspace on this browser already, and how to sign them out of it. */
const whoIsHere = async (req: Request, res: Response, orgId: string) => {
  const session = (await memberSessions(req)).find((member) => member.orgId === orgId);

  if (session) {
    const { userId, sessionId, since, endsAt } = session;

    const end = async () => {
      await endForGood(sessionId, endsAt);
      await forgetMemberSessions(req, res, [orgId]);
    };

    return { userId, since, end };
  }

  const person = await personOfCookie(req);
  const row = person && (await accessible(person)).find((member) => member.orgId === orgId);

  return row
    ? {
        userId: row.userId,
        since: Math.floor(person.startedAt.getTime() / 1000),
        end: () => endAccountSession(req, res),
      }
    : null;
};

type Member = NonNullable<Moving['member']>;

/** Goes on with the member's session here, as the same one: signing out ends it at both addresses. */
const goOn = async (req: Request, res: Response, org: string, member: Member) => {
  const left = (await whoLeft(req, org)).some(
    ({ id, at }) => id === member.id && at >= member.since,
  );

  // They signed out here since: what the old address still holds is over too.
  if (left) {
    await endForGood(member.session, new Date((member.since + MAX_SESSION_SECONDS) * 1000));

    return null;
  }

  if (!(await memberOf(org, member.id, member.version, member.session))) return null;

  await startSession(req, res, {
    userId: member.id,
    orgId: org,
    sessionVersion: member.version,
    sessionId: member.session,
    signedInAt: member.since,
  });

  return member.id;
};

/**
 * Signs a browser that comes from a workspace's old address in, with the ticket that address gave
 * it. Whoever works in the workspace here already stays who they are.
 */
export const arriveWith = async (req: Request, res: Response, ticket: string) => {
  const moving = await readTicket(ticket);

  if (!moving) return { member: null, own: false };

  const { org, member, left } = moving;
  const first = await spend(moving);
  const here = await whoIsHere(req, res, org);
  const isOver = first && here && left?.id === here.userId && left.at >= here.since;

  if (isOver) await here.end();

  const arrived =
    here && !isOver ? here.userId : first && member ? await goOn(req, res, org, member) : null;

  return {
    member: arrived,
    /** Whether what the old address kept is theirs; its session's, when it had one. */
    own: member || left ? arrived !== null && arrived === member?.id : true,
  };
};
