import type { ProfileChange } from '@erxes/core-contract';
import { accountLogins, accounts, type Transaction, withAccount } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { billingEnabled, serverPages } from '~/extensions/web';
import { fail } from '~/http/errors';
import { platformManaged } from '../assistant/providers';
import { linkChanges } from '../users/userProfile';
import { recordAccountEvent } from './activity';
import { claimMembers, workspacesOf } from './membership';
import { connectedMethods } from './connectedMethods';
import { type Person, registrationOpen } from './session';
import { syncWorkspaces } from './syncProfile';

const signInAgain = () => fail('UNAUTHORIZED', 'Sign in again');

/** The person's profile, as their account keeps it. */
export const profileOf = async (person: Person) => {
  const [row] = await withAccount(person.accountId, (tx) =>
    tx
      .select({ profile: accounts, login: accountLogins })
      .from(accounts)
      .innerJoin(accountLogins, eq(accountLogins.accountId, accounts.id))
      .limit(1),
  );

  if (!row) throw signInAgain();

  return row;
};

/** Who is signed in, what they may do and every workspace they work in, new ones included. */
export const identity = async (person: Person) => {
  const [{ profile, login }, { locked }, methods] = await Promise.all([
    profileOf(person),
    claimMembers(person.accountId, person.email),
    connectedMethods(person.accountId),
  ]);

  return {
    ...profile,
    email: login.email,
    hasPassword: login.passwordHash !== null,
    twoFactor: login.factor?.lastStep != null,
    canCreate: registrationOpen(),
    billingEnabled: billingEnabled(),
    erxesAi: platformManaged('erxes'),
    serverPages: await serverPages({
      email: login.email,
      fullName: profile.fullName,
      workspace: null,
    }),
    organizations: await workspacesOf(person),
    locked,
    methods,
  };
};

const applyChange = async (tx: Transaction, accountId: string, input: ProfileChange) => {
  const { appearance, links, notificationGroups, ...fields } = input;

  const [current] = await tx
    .select({ links: accounts.links, notificationGroups: accounts.notificationGroups })
    .from(accounts)
    .for('update')
    .limit(1);

  if (!current) throw signInAgain();

  await tx
    .update(accounts)
    .set({
      ...fields,
      links: links && linkChanges(links, current.links),
      notificationGroups: notificationGroups && {
        ...current.notificationGroups,
        ...notificationGroups,
      },
      appearance: appearance && sql`${accounts.appearance} || ${JSON.stringify(appearance)}::jsonb`,
      updatedAt: sql`now()`,
    })
    .where(eq(accounts.id, accountId));
};

/** Changes the profile here and on the person's member in every workspace; fields left out stay. */
export const updateIdentity = async (person: Person, input: ProfileChange) => {
  if (input.notificationGroups && 'security' in input.notificationGroups) {
    throw fail('NOT_ALLOWED', 'Security notifications are always on');
  }

  await withAccount(person.accountId, async (tx) => {
    await applyChange(tx, person.accountId, input);
    await recordAccountEvent(tx, person.accountId, 'account.updated', {
      fields: Object.keys(input).toSorted(),
    });
  });

  await syncWorkspaces(person, input);
};
