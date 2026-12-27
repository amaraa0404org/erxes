import { runAs, withOrg } from '@erxes/core-db';
import type { Request, Response } from 'express';
import { endAccountSession, type Person, personOfCookie } from '~/http/accountSession';
import { sessionClaims } from '~/http/auth';
import { endForGood } from '~/http/endedSessions';
import { memberOf } from '~/http/members';
import { forgetMemberSessions } from '~/http/memberSessions';
import { requestedOrg } from '~/http/requestedOrg';
import { recordAudit } from '~/modules/audit/audit.service';
import { forgetAssistantSession } from '~/modules/notifications/assistantPush';
import { type CoreContext, httpOf } from '~/orpc';
import { rememberLeft } from '../moving/left';
import { membershipsOf } from '../personal/membership';
import { forgetMemberConfirmed } from './memberSecurity';

interface Session {
  orgId: string;
  userId: string;
  sessionId: string;
}

/** The member's phone stops getting this session's notifications, and the log says they left. */
const forgetSession = async ({ orgId, userId, sessionId }: Session) => {
  const member = await memberOf(orgId, userId);

  if (!member) return;

  await withOrg(orgId, (tx) =>
    runAs(member, async () => {
      await forgetAssistantSession(tx, sessionId);
      await recordAudit(tx, {
        action: 'auth.signed_out',
        targetType: 'user',
        targetId: userId,
      });
    }),
  );
};

type Leaving = NonNullable<Awaited<ReturnType<typeof sessionClaims>>>;

/** Ends one member's session, here and at every address that holds it: the other workspaces stay. */
const endMember = async (req: Request, res: Response, member: Leaving) => {
  await forgetMemberConfirmed(member);
  await forgetSession(member);
  await endForGood(member.sessionId, member.endsAt);
  await forgetMemberSessions(req, res, [member.orgId]);
};

const endPerson = async (req: Request, res: Response, { accountId, sessionId }: Person) => {
  const memberships = await membershipsOf(accountId);

  await Promise.all(memberships.map((row) => forgetSession({ ...row, sessionId })));
  await endAccountSession(req, res);

  return memberships;
};

/** Whose session a call that signs out works with: as `authenticate` finds it. */
const whoLeaves = async (req: Request) => {
  const isPersonal = !req.headers.authorization && !requestedOrg(req);
  const first = isPersonal ? await personOfCookie(req) : null;
  const member = first ? null : await sessionClaims(req);

  const isLive =
    member &&
    (await memberOf(member.orgId, member.userId, member.sessionVersion, member.sessionId));

  return { member, person: first ?? (isLive ? null : await personOfCookie(req)) };
};

export const signOut = async (context: CoreContext) => {
  const { req, res } = httpOf(context);
  const { member, person } = await whoLeaves(req);

  if (member) await endMember(req, res, member);

  const theirs = person ? await endPerson(req, res, person) : [];

  await rememberLeft(req, res, { member, accountId: person?.accountId });

  return {
    ok: true as const,
    workspaces: [...(member ? [member] : []), ...theirs].map(({ orgId }) => orgId),
  };
};
