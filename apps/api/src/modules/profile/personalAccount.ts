import {
  accountEvents,
  accountMembers,
  accounts,
  assistantAppearances,
  newId,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import type { ACCOUNT_EVENT_ACTIONS, ACCOUNT_MEMBER_KINDS } from '@erxes/core-db/enums';
import { and, eq, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import type { HomeSession } from '~/modules/workspaces/links';

/** The browser's own member, at the session version its cookie was signed at. */
export type PersonalSession = HomeSession & { sessionVersion: number };

/** The account a personal session works in, proved by the resolver, and how its member reaches it. */
export interface MyAccount {
  accountId: string;
  kind: (typeof ACCOUNT_MEMBER_KINDS)[number];
  home: PersonalSession;
}

/** Records a change in the account's own log: who did it, never the values. */
export const recordAccountEvent = (
  tx: Transaction,
  accountId: string,
  action: (typeof ACCOUNT_EVENT_ACTIONS)[number],
  actor: HomeSession | null = null,
  metadata: Record<string, unknown> = {},
) =>
  tx.insert(accountEvents).values({
    id: newId(),
    accountId,
    action,
    actorOrgId: actor?.orgId ?? null,
    actorUserId: actor?.userId ?? null,
    metadata,
  });

/** One resolution per member at a time: two first requests make one account, not two. */
const lockMember = (tx: Transaction, home: HomeSession) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('core_account_members'), hashtext(${`${home.orgId}/${home.userId}`}))`,
  );

/** The member as the account starts from: their names and choices, never a credential. */
const seedOf = (home: HomeSession) =>
  withOrg(home.orgId, async (tx) => {
    const [member] = await tx
      .select({
        fullName: users.fullName,
        firstName: users.firstName,
        lastName: users.lastName,
        avatarUrl: users.avatarUrl,
        phone: users.phone,
        description: users.description,
        links: users.links,
        appearance: users.appearance,
        notificationSettings: users.notificationSettings,
        sessionVersion: users.sessionVersion,
        body: assistantAppearances.body,
        color: assistantAppearances.color,
        expression: assistantAppearances.expression,
      })
      .from(users)
      .leftJoin(assistantAppearances, eq(assistantAppearances.userId, users.id))
      .where(eq(users.id, home.userId))
      .limit(1);

    return member;
  });

/** The member's bindings, each with whether it still holds at the member's session version. */
const bindingsOf = (home: HomeSession) =>
  withOrg(home.orgId, (tx) =>
    tx
      .select({
        kind: accountMembers.kind,
        accountId: accountMembers.accountId,
        holds: sql<boolean>`${accountMembers.sessionVersion} = ${users.sessionVersion}`,
      })
      .from(accountMembers)
      .innerJoin(users, eq(users.id, accountMembers.userId))
      .where(eq(accountMembers.userId, home.userId)),
  );

/**
 * A new own account for the member, seeded from their names and choices. A previous own account
 * whose binding no longer holds stays with its other members, or alone; it is never reopened.
 */
const createOwnAccount = async (tx: Transaction, home: PersonalSession, previous?: string) => {
  const seed = await seedOf(home);

  if (seed?.sessionVersion !== home.sessionVersion) {
    throw fail('UNAUTHORIZED', 'Sign in to continue');
  }

  const accountId = newId();

  await tx.insert(accounts).values({
    id: accountId,
    fullName: seed.fullName,
    firstName: seed.firstName,
    lastName: seed.lastName,
    avatarUrl: seed.avatarUrl,
    phone: seed.phone,
    description: seed.description,
    links: seed.links ?? {},
    appearance: seed.appearance,
    notifyByEmail: seed.notificationSettings.email ?? true,
    notifyInBrowser: seed.notificationSettings.browser ?? true,
    notificationGroups: seed.notificationSettings.groups ?? {},
    assistantBody: seed.body ?? undefined,
    assistantColor: seed.color ?? undefined,
    assistantExpression: seed.expression ?? undefined,
  });

  await withOrg(home.orgId, (orgTx) =>
    orgTx
      .insert(accountMembers)
      .values({ userId: home.userId, accountId, kind: 'own', sessionVersion: home.sessionVersion })
      .onConflictDoUpdate({
        target: [accountMembers.orgId, accountMembers.userId, accountMembers.kind],
        set: { accountId, sessionVersion: home.sessionVersion, createdAt: sql`now()` },
      }),
  );

  await recordAccountEvent(tx, accountId, 'account.created', home);

  if (previous) await recordAccountEvent(tx, previous, 'account.detached', home);

  return accountId;
};

/** A binding that stopped holding goes, and its account's log says so. */
const dropJoined = async (tx: Transaction, home: PersonalSession, accountId: string) => {
  await withOrg(home.orgId, (orgTx) =>
    orgTx
      .delete(accountMembers)
      .where(and(eq(accountMembers.userId, home.userId), eq(accountMembers.kind, 'joined'))),
  );
  await recordAccountEvent(tx, accountId, 'account.detached', home);
};

/**
 * The personal account of the browser's own member, inside a `withSystem` scope: the account
 * shared to it while multi-organisation sessions are on, else its own, made on first use. Only
 * bindings at the member's current session version count: after a reset, disable or enable the
 * member starts a new account, and the old one stays with whoever still reaches it.
 */
export const resolveMyAccount = (home: PersonalSession): Promise<MyAccount> =>
  withSystem('personal account', async (tx) => {
    await lockMember(tx, home);

    const bindings = await bindingsOf(home);
    const joined = bindings.find((row) => row.kind === 'joined');
    const own = bindings.find((row) => row.kind === 'own');

    // Turning multi-organisation sessions off keeps the share, unused, for when they come back.
    if (joined?.holds && config.auth.multiOrg) {
      return { accountId: joined.accountId, kind: 'joined', home };
    }

    if (joined && !joined.holds) await dropJoined(tx, home, joined.accountId);

    if (own?.holds) return { accountId: own.accountId, kind: 'own', home };

    return { accountId: await createOwnAccount(tx, home, own?.accountId), kind: 'own', home };
  });
