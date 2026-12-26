import {
  caller,
  type Db,
  newId,
  requestOrgId,
  type Transaction,
  users,
  withOrg,
} from '@erxes/core-db';
import { inArray, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { oneRow } from '~/lib/rows';
import { recordAudit } from '~/modules/audit/audit.service';
import { hashPassword } from '~/lib/crypto';
import { sendInvitations } from '~/modules/auth/tokens.service';
import { accountsWith, placesOf } from '~/modules/people/places';
import { assertAssignable } from '~/modules/roles/roles.service';
import { splitFullName } from './userProfile';
import type { UserRow } from './userRows';

interface InviteInput {
  email: string;
  role: string;
  password?: string;
  fullName?: string;
  username?: string;
}

/** A new member row: with a password they can sign in at once, otherwise they stay invited. */
const inviteValues = async (input: InviteInput) => ({
  id: newId(),
  email: emailOf(input),
  ...(input.fullName ? { ...splitFullName(input.fullName), fullName: input.fullName } : {}),
  username: input.username ?? null,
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

/** 409 TAKEN naming the emails of members, those invited by their account included. */
const assertNew = async (
  tx: Transaction,
  emails: string[],
  people: Awaited<ReturnType<typeof accountsWith>>,
) => {
  const rows = await tx
    .select({ email: users.email })
    .from(users)
    .where(inArray(sql`lower(${users.email})`, emails));

  const places = await placesOf(tx, people);

  const taken = new Set([
    ...rows.flatMap(({ email }) => (email ? [email.toLowerCase()] : [])),
    ...people.flatMap(({ id, email }) => (places.has(id) ? [email] : [])),
  ]);

  if (taken.size) {
    const values = [...taken];

    throw fail('TAKEN', `Already a team member: ${values.join(', ')}`, { field: 'email', values });
  }
};

const inviteAll = async (entries: InviteInput[]) => {
  assertInvitable(entries);

  const emails = entries.map(emailOf);
  const people = await accountsWith(emails);

  return withOrg(requestOrgId(), async (tx) => {
    await assertAssignable(
      tx,
      entries.map((entry) => entry.role),
    );
    await assertNew(tx, emails, people);

    const values = await Promise.all(entries.map((entry) => inviteValues(entry)));
    const rows = await tx.insert(users).values(values).returning();

    await announceInvites(tx, rows);

    return rows;
  });
};

export const inviteUser = async (input: InviteInput) => oneRow(await inviteAll([input]));

/** Several invitations in one go: all are created, or none (409 names the taken emails). */
export const inviteUsers = async (entries: InviteInput[]) => {
  const emails = entries.map(emailOf);
  const repeated = [...new Set(emails.filter((email, index) => emails.indexOf(email) !== index))];

  if (repeated.length) {
    throw fail('TAKEN', `Invited twice: ${repeated.join(', ')}`, {
      field: 'email',
      values: repeated,
    });
  }

  return { data: await inviteAll(entries) };
};
