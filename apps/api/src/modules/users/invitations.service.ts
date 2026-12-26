import { caller, type Db, newId, requestOrgId, users, withOrg } from '@erxes/core-db';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { oneRow } from '~/lib/rows';
import { inOrder } from '~/lib/sequence';
import { recordAudit } from '~/modules/audit/audit.service';
import { hashPassword } from '~/lib/crypto';
import { sendInvitations } from '~/modules/auth/tokens.service';
import { accountsWith, isTaken, type Place, placesOf } from '~/modules/people/places';
import { assertAssignable } from '~/modules/roles/roles.service';
import { hasRefused, memberBefore, refusedBy, reviveMember } from './inviteAgain';
import { splitFullName } from './userProfile';
import type { UserRow } from './userRows';

interface InviteInput {
  email: string;
  role: string;
  password?: string;
  fullName?: string;
  username?: string;
}

/** What an invitation makes a member: active at once with a password, otherwise invited. */
const inviteValues = async (input: InviteInput) => ({
  email: emailOf(input),
  ...(input.fullName ? { ...splitFullName(input.fullName), fullName: input.fullName } : {}),
  username: input.username,
  role: input.role,
  status: input.password ? ('active' as const) : ('invited' as const),
  passwordHash: input.password ? await hashPassword(input.password) : null,
  invitedBy: caller('user').userId,
});

/** Audits the invitations, and emails those invited without a password (sent once the invite commits). */
const announceInvites = async (tx: Db, rows: UserRow[]) => {
  await recordAudit(
    tx,
    rows.map((row) => ({
      action: 'user.invited',
      targetType: 'user',
      targetId: row.id,
      targetLabel: row.email,
      metadata: { role: row.role, status: row.status },
    })),
  );

  await sendInvitations(
    tx,
    rows.flatMap(({ id, email, status }) => (status === 'invited' && email ? [{ id, email }] : [])),
  );
};

/**
 * People with an account of their own sign in with it everywhere, so nobody else sets a password
 * for them: with one, a member would also be active in a workspace they never agreed to join.
 * Their username is theirs to choose too.
 */
const assertInvitable = (entries: InviteInput[]) => {
  if (!config.auth.multiOrg) return;

  if (entries.some((entry) => entry.password !== undefined)) {
    throw fail('NOT_ENABLED', 'People sign in with their own account: invite without a password');
  }

  if (entries.some((entry) => entry.username !== undefined)) {
    throw fail('NOT_ENABLED', 'People choose their own username: invite without one');
  }
};

const emailOf = (entry: InviteInput) => entry.email.trim().toLowerCase();

/** 409 TAKEN naming whoever is on the team or still to answer, 400 whoever declined for good. */
const assertFree = (emails: string[], places: Place[][]) => {
  const emailsWhere = (test: (own: Place[]) => boolean) =>
    emails.filter((_, index) => test(places[index] ?? []));

  const values = emailsWhere((own) => own.some(isTaken));

  if (values.length) {
    throw fail('TAKEN', `Already a team member: ${values.join(', ')}`, { field: 'email', values });
  }

  const refused = emailsWhere((own) => hasRefused(own.map(({ member }) => member)));

  if (refused.length) throw refusedBy(refused);
};

/** Each email once, and each person: two addresses may be the same member's. */
const assertOnce = (emails: string[], who: string[] = emails) => {
  const values = [...new Set(emails.filter((_, index) => who.indexOf(who[index] ?? '') !== index))];

  if (values.length) {
    throw fail('TAKEN', `Invited twice: ${values.join(', ')}`, { field: 'email', values });
  }
};

const inviteAll = async (entries: InviteInput[]) => {
  const emails = entries.map(emailOf);

  assertOnce(emails);
  assertInvitable(entries);

  const people = await accountsWith(emails);
  const values = await Promise.all(entries.map((entry) => inviteValues(entry)));

  const invitees = emails.map((email) => ({
    email,
    accountId: people.find((person) => person.email === email)?.id,
  }));

  return withOrg(requestOrgId(), async (tx) => {
    // It also holds the organisation, so two invitations of one person go one after the other.
    await assertAssignable(
      tx,
      entries.map((entry) => entry.role),
    );

    const places = await placesOf(tx, invitees);

    assertFree(emails, places);
    assertOnce(
      emails,
      emails.map((email, index) => places[index]?.[0]?.member.id ?? email),
    );

    const invited: UserRow[] = [];
    const added: (typeof users.$inferInsert)[] = [];

    await inOrder(values, async (value, index) => {
      const before = await memberBefore(tx, places[index] ?? []);

      if (before) invited.push(await reviveMember(tx, before.id, value));
      else added.push({ id: newId(), ...value });
    });

    if (added.length) invited.push(...(await tx.insert(users).values(added).returning()));

    const rows = emails.flatMap((email) => invited.filter((row) => row.email === email));

    await announceInvites(tx, rows);

    return rows;
  });
};

export const inviteUser = async (input: InviteInput) => oneRow(await inviteAll([input]));

/** Several invitations in one go: all are created, or none (the error names the emails). */
export const inviteUsers = async (entries: InviteInput[]) => ({ data: await inviteAll(entries) });
