import type { AccountActivity, coreContract } from '@erxes/core-contract';
import { auditLogs, caller, db, requestOrgId, withOrg } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { verifyPassword } from '~/lib/crypto';
import { type CoreContext, httpOf } from '~/orpc';
import { recordAudit } from '../audit/audit.service';
import {
  assertWay,
  confirmFirst,
  countConfirming,
  forgetConfirmed,
  hasConfirmed,
  keepConfirmed,
} from './confirmation';
import { assertNotLockedOut, checkSecondStep, findMember } from './twoFactor.service';

/** What a member confirms with; nothing for one who came in without a password (an invitation, Google). */
const waysOf = (member: { totpEnabledAt: Date | null; passwordHash: string | null }) => {
  if (member.totpEnabledAt) return ['app', 'recovery'] as const;

  return member.passwordHash === null ? [] : (['password'] as const);
};

const inMyOrg = <T>(work: () => Promise<T>) => withOrg(requestOrgId(), work);

interface MemberSession {
  orgId: string;
  userId: string;
  sessionId: string;
}

const nameOf = ({ orgId, userId, sessionId }: MemberSession) => `${orgId}:${userId}:${sessionId}`;

/** The member's session on this browser; null for a caller that isn't one, which can't confirm. */
export const sessionOf = (context: CoreContext) => {
  const { sessionId } = httpOf(context).req;

  return sessionId ? { orgId: requestOrgId(), userId: caller('user').userId, sessionId } : null;
};

const isDone = async (context: CoreContext, ways: readonly string[]) => {
  const session = sessionOf(context);

  return ways.length === 0 || (session !== null && (await hasConfirmed(nameOf(session))));
};

/** Runs `work` in the member's organisation once this browser confirmed. 403 CONFIRM_FIRST before. */
export const confirmed = async <T>(context: CoreContext, work: () => Promise<T>) => {
  const member = await inMyOrg(() => findMember(db()));

  if (!(await isDone(context, waysOf(member)))) throw confirmFirst();

  return inMyOrg(work);
};

const provePassword = async (typed: string) => {
  const { userId } = caller('user');

  await assertNotLockedOut(requestOrgId(), userId);

  const member = await inMyOrg(() => findMember(db()));

  if (await verifyPassword(typed, member.passwordHash)) return;

  // Its own transaction, committed before the answer, so failures reach the lockout.
  await inMyOrg(() =>
    recordAudit(db(), {
      action: 'auth.sign_in_failed',
      targetType: 'user',
      targetId: userId,
      targetLabel: member.email,
      metadata: { reason: 'wrong password' },
    }),
  );

  throw fail('WRONG_PASSWORD', 'The password is not right');
};

export const confirmMember = async (
  context: CoreContext,
  { way, value }: InferContractRouterInputs<typeof coreContract>['auth']['confirm'],
) => {
  const session = sessionOf(context);
  const member = await inMyOrg(() => findMember(db()));

  if (!session) throw fail('NOT_ALLOWED', 'This needs a browser that is signed in');

  assertWay([...waysOf(member)], way);
  await countConfirming(`${requestOrgId()}:${member.id}`);

  if (way === 'password') await provePassword(value);
  else {
    await checkSecondStep(
      requestOrgId(),
      member.id,
      way === 'app' ? { code: value } : { recoveryCode: value },
    );
  }

  await keepConfirmed(nameOf(session));
};

/** Ends what this browser confirmed: it signs out, or the account asks for more from now on. */
export const forgetMemberConfirmed = (session: MemberSession) => forgetConfirmed(nameOf(session));

/** What the member's own page shows of the audit log, as a person's account calls the same things. */
const ACTIONS = new Map<string, AccountActivity['action']>([
  ['auth.signed_in', 'account.signed_in'],
  ['auth.sign_in_failed', 'account.sign_in_failed'],
  ['auth.password_set', 'account.password_changed'],
  ['auth.password_changed', 'account.password_changed'],
  ['auth.password_reset', 'account.password_changed'],
  ['user.password_set', 'account.password_changed'],
  ['auth.two_factor_enabled', 'account.two_factor_enabled'],
  ['auth.two_factor_disabled', 'account.two_factor_disabled'],
  ['auth.signed_out_everywhere', 'account.sessions_ended'],
]);

const aboutMe = (actions: string[], limit: number) =>
  db()
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.targetType, 'user'),
        eq(auditLogs.targetId, caller('user').userId),
        inArray(auditLogs.action, actions),
      ),
    )
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(limit);

export const memberActivity = async () => {
  const rows = await aboutMe([...ACTIONS.keys()], 25);

  return rows.flatMap(({ id, action, ip, userAgent, createdAt }) => {
    const shown = ACTIONS.get(action);

    return shown ? [{ id, action: shown, ip, userAgent, method: null, createdAt }] : [];
  });
};

export const memberSecurity = async (context: CoreContext) => {
  const passwordActions = [...ACTIONS.keys()].filter((action) => action.includes('.password_'));

  const { member, changed } = await inMyOrg(async () => ({
    member: await findMember(db()),
    changed: (await aboutMe(passwordActions, 1))[0],
  }));

  const ways = waysOf(member);
  const set = member.passwordHash !== null;

  return {
    email: member.email,
    password: { set, changedAt: set ? (changed?.createdAt ?? null) : null },
    twoFactor: {
      on: member.totpEnabledAt !== null,
      recoveryCodes: member.totpEnabledAt ? (member.recoveryCodes?.length ?? 0) : null,
    },
    passkeys: [],
    methods: [],
    confirm: { done: await isDone(context, ways), ways: [...ways] },
  };
};
