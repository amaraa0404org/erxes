import type { coreContract } from '@erxes/core-contract';
import { accounts, caller, newId, requestOrgId, users, withOrg, withSystem } from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { and, eq, isNotNull } from 'drizzle-orm';
import { fail, notFound } from '~/http/errors';
import { personLimit } from '~/http/rateLimit';
import { oneRow } from '~/lib/rows';
import { logger } from '~/logger';
import type { CoreContext } from '~/orpc';
import { recordAudit } from '../audit/audit.service';
import { invitationEmails, recordInvitationSent, resendByEmail } from '../auth/tokens.service';
import { sendFromServer } from '../email/serverEmail';
import { type EmailPayload, renderEmail } from '../email/templates';
import { personOf } from '../personal/session';
import { assertAssignable } from '../roles/roles.service';
import { hasRefused, memberBefore, refusedBy, reviveMember } from '../users/inviteAgain';
import { findUser, memberLabel } from '../users/userRows';
import { shownName } from './people.service';
import { isTaken, placesOf } from './places';

const log = logger.child({ component: 'person invitations' });

const countInvitations = personLimit('people-invite', [{ windowSeconds: 3600, max: 60 }]);

/** Emails to one person about invitations, from every workspace together. */
const countEmails = personLimit('people-invite-email', [{ windowSeconds: 3600, max: 10 }]);

/**
 * Emails a person their invitation from the server itself. The organisation's delivery log and
 * mail provider never see it: they would show the address.
 */
const emailPerson = async (accountId: string, email: EmailPayload) => {
  await countEmails(accountId);
  await sendFromServer({ to: email.to, ...renderEmail(email) });
};

/**
 * Invites the person behind an account. Their member has no email until they accept, so nothing in
 * the organisation tells whoever invited them the address.
 */
export const invitePerson = async (
  context: CoreContext,
  {
    accountId,
    role,
  }: InferContractRouterInputs<typeof coreContract>['people']['invite'] & {
    role: string;
  },
) => {
  await countInvitations(personOf(context).accountId);

  const [person] = await withSystem('the person to invite', (tx) =>
    tx
      .select({
        id: accounts.id,
        email: accounts.email,
        username: accounts.username,
        fullName: shownName,
        firstName: accounts.firstName,
        lastName: accounts.lastName,
        avatarUrl: accounts.avatarUrl,
      })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), isNotNull(accounts.username)))
      .limit(1),
  );

  if (!person) throw notFound('Person');

  const { id, email, firstName, lastName, ...shown } = person;

  const { member, emails } = await withOrg(requestOrgId(), async (tx) => {
    await assertAssignable(tx, role);

    const [places = []] = await placesOf(tx, [{ email, accountId: id }]);

    if (places.some(isTaken)) {
      throw fail('TAKEN', `@${shown.username} is on the team or invited already`, {
        field: 'accountId',
      });
    }

    if (hasRefused(places.map((place) => place.member))) throw refusedBy([`@${shown.username}`]);

    const values = {
      ...shown,
      ...(shown.fullName ? { firstName, lastName } : {}),
      email: null,
      invitedAccountId: id,
      role,
      status: 'invited' as const,
      invitedBy: caller('user').userId,
    };

    const before = await memberBefore(tx, places);

    // One member stands for the account: the one invited again, whichever stood for it before.
    await tx.update(users).set({ invitedAccountId: null }).where(eq(users.invitedAccountId, id));

    const row = before
      ? await reviveMember(tx, before.id, values)
      : oneRow(
          await tx
            .insert(users)
            .values({ id: newId(), ...values })
            .returning(),
        );

    await recordAudit(tx, {
      action: 'user.invited',
      targetType: 'user',
      targetId: row.id,
      targetLabel: memberLabel(row),
      metadata: { role, status: row.status },
    });

    return { member: row, emails: await invitationEmails(tx, [{ id: row.id, email }]) };
  });

  // The invitation waits in their workspaces list too, so it stands when its email fails.
  await Promise.all(emails.map((one) => emailPerson(id, one))).catch((error: unknown) =>
    log.error({ err: error, userId: member.id }, 'an invitation was not emailed'),
  );

  return member;
};

/** Emails an invited member a new link; earlier ones stop working. */
export const resendInvitation = async (userId: string) => {
  const orgId = requestOrgId();
  const member = await withOrg(orgId, (tx) => findUser(tx, userId));
  const { invitedAccountId } = member;

  if (!invitedAccountId || member.status !== 'invited') {
    return withOrg(orgId, (tx) => resendByEmail(tx, member));
  }

  const [person] = await withSystem('an invited person’s email', (tx) =>
    tx
      .select({ email: accounts.email })
      .from(accounts)
      .where(eq(accounts.id, invitedAccountId))
      .limit(1),
  );

  if (!person) throw notFound('Person');

  const emails = await withOrg(orgId, async (tx) => {
    const ready = await invitationEmails(tx, [{ id: userId, email: person.email }]);

    await recordInvitationSent(tx, member);

    return ready;
  });

  await Promise.all(emails.map((one) => emailPerson(invitedAccountId, one)));

  return { ok: true as const };
};
