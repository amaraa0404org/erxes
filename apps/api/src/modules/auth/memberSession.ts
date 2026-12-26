import { withOrg } from '@erxes/core-db';
import { startSession } from '~/http/session';
import { httpOf, type CoreContext } from '~/orpc';
import { sessionVersionOf } from './account.service';

/** Signs the member in on this browser (HttpOnly session cookie), or goes on with `sessionId` there. */
export const startMemberSession = async (
  context: CoreContext,
  userId: string,
  orgId: string,
  sessionId?: string,
) => {
  const sessionVersion = await withOrg(orgId, () => sessionVersionOf(userId));
  const { req, res } = httpOf(context);

  await startSession(req, res, { userId, orgId, sessionVersion, sessionId });
};

type Answer = { user: { id: string }; organization: { id: string } } | object;

/** A checked sign-in starts the session; one that owes a second step gets none until then. */
export const finishSignIn = async <T extends Answer>(context: CoreContext, result: T) => {
  if ('user' in result) await startMemberSession(context, result.user.id, result.organization.id);

  return result;
};
