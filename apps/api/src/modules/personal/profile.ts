import type { ProfileChange } from '@erxes/core-contract';
import {
  accountIdentities,
  accounts,
  PASSWORD_IDENTITY,
  type Transaction,
  withAccount,
  withSystem,
} from '@erxes/core-db';
import { eq, getTableColumns, sql } from 'drizzle-orm';
import { billingEnabled, contactHost, serverPages } from '~/extensions/web';
import { fail } from '~/http/errors';
import { platformManaged } from '../assistant/providers';
import { linkChanges } from '../users/userProfile';
import { recordAccountEvent } from './activity';
import { claimMembers } from './claimMembers';
import { ownWorkspaces, workspacesAndDeleted } from './membership';
import { type Person, registrationOpen } from './session';
import { provedEmail } from './provenEmail';
import { syncWorkspaces } from './syncProfile';
import { assertNotReserved, giveUsername } from './usernames';

const signInAgain = () => fail('UNAUTHORIZED', 'Sign in again');

/** The person's profile, as their account keeps it. */
export const profileOf = async ({ accountId }: Pick<Person, 'accountId'>) => {
  const [row] = await withAccount(accountId, (tx) =>
    tx
      .select({ ...getTableColumns(accounts), password: accountIdentities })
      .from(accounts)
      .leftJoin(accountIdentities, eq(accountIdentities.method, PASSWORD_IDENTITY))
      .limit(1),
  );

  if (!row) throw signInAgain();

  const { password, ...profile } = row;

  return {
    ...profile,
    hasPassword: password !== null,
    passwordChangedAt: password?.updatedAt ?? null,
  };
};

/** Who is signed in, what they may do and every workspace they work in, new ones included. */
export const identity = async (person: Person) => {
  const [profile, { locked }] = await Promise.all([
    profileOf(person),
    claimMembers(person.accountId, person.email),
  ]);

  const { fullName } = profile;

  return {
    ...profile,
    // An account made before usernames, by a server that didn't know them.
    username: profile.username ?? (fullName && (await giveUsername({ id: profile.id, fullName }))),
    twoFactor: profile.twoFactorEnabled,
    canCreate: registrationOpen(),
    ...(await withSystem('own workspaces', (tx) => ownWorkspaces(tx, person.accountId))),
    billingEnabled: billingEnabled(),
    erxesAi: platformManaged('erxes'),
    serverPages: await serverPages({
      accountId: person.accountId,
      email: provedEmail(person),
      fullName: profile.fullName,
      workspace: null,
    }),
    contactHost: contactHost(),
    ...(await workspacesAndDeleted(person)),
    locked,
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

  assertNotReserved(input.username);

  await withAccount(person.accountId, async (tx) => {
    await applyChange(tx, person.accountId, input);
    await recordAccountEvent(tx, person.accountId, 'account.updated', {
      fields: Object.keys(input).toSorted(),
    });
  });

  await syncWorkspaces(person, input);
};
