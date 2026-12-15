import {
  organizations,
  runAs,
  system,
  type Transaction,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import { recordAudit } from '~/modules/audit/audit.service';
import { atSubdomain, notDeleted } from '~/modules/organizations/live';
import { fail } from '~/http/errors';
import { verifyPassword } from '~/lib/crypto';
import { asMember } from './account.service';
import { assertNotLockedOut, isLockedOut, lockedOut } from './twoFactor.service';

/** The organisation a sign-in names: by its id (CORE_MULTI_ORG) or its subdomain. None: any. */
export type SignInScope = { organizationId: string } | { subdomain: string } | undefined;

/** The most accounts one email is checked against before an organisation is named. */
const MAX_ACCOUNTS = 10;

export const invalidCredentials = () => fail('INVALID_CREDENTIALS', 'Wrong email or password');

/** The organisation `scope` names, as a condition on `organizations`. */
const organizationIn = (scope: SignInScope): SQL | undefined => {
  if (!scope) return notDeleted;

  return 'subdomain' in scope
    ? atSubdomain(scope.subdomain)
    : and(notDeleted, eq(organizations.id, scope.organizationId));
};

/**
 * The members with this email who sign in, in the organisation named or, with none named, in
 * every one. Named by id, the lookup runs in that organisation's scope; else it is the one narrow
 * lookup across organisations, by email.
 */
const accountsWith = (email: string, scope: SignInScope, limit: number) => {
  const lookup = (tx: Transaction) =>
    tx
      .select({ user: users, organization: organizations })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(
        and(
          sql`lower(${users.email}) = ${email}`,
          eq(users.canSignIn, true),
          // erxes support comes in only through erxes.io's link.
          eq(users.isSupport, false),
          organizationIn(scope),
        ),
      )
      .limit(limit);

  return scope && 'organizationId' in scope
    ? withOrg(scope.organizationId, lookup)
    : withSystem('sign-in discovery', lookup);
};

export type Account = Awaited<ReturnType<typeof accountsWith>>[number];

/** A failed sign-in goes in the audit log: the account's, or the organisation's for an unknown email. */
const recordFailure = async (
  match: Account | undefined,
  valid: boolean,
  email: string,
  scope: SignInScope,
) => {
  if (match) {
    await withOrg(match.user.orgId, (tx) =>
      runAs(asMember(match.user), () =>
        recordAudit(tx, {
          action: 'auth.sign_in_failed',
          targetType: 'user',
          targetId: match.user.id,
          targetLabel: match.user.email,
          metadata: { reason: valid ? `account ${match.user.status}` : 'wrong password' },
        }),
      ),
    );

    return;
  }

  // An unknown email at a known organisation: worth seeing (guessing, typos).
  if (!scope) return;

  const [organization] = await withSystem('sign-in discovery', (tx) =>
    tx.select({ id: organizations.id }).from(organizations).where(organizationIn(scope)).limit(1),
  );

  if (!organization) return;

  await withOrg(organization.id, (tx) =>
    runAs(system('sign-in'), () =>
      recordAudit(tx, {
        action: 'auth.sign_in_failed',
        targetType: 'user',
        targetLabel: email,
        metadata: { reason: 'unknown email' },
      }),
    ),
  );
};

/**
 * The one account this email and password open, in the organisation named or the only one with
 * the email. An email several organisations have needs the organisation named first. Every other
 * failure answers the same, so the response never tells whether an email exists.
 */
export const checkAccount = async (email: string, password: string, scope: SignInScope) => {
  const rows = await accountsWith(email, scope, 2);

  if (rows.length > 1) {
    throw fail(
      'ORGANIZATION_REQUIRED',
      'This email belongs to several organisations: sign in at your organisation address',
    );
  }

  const [match] = rows;

  if (match) await assertNotLockedOut(match.user.orgId, match.user.id);

  const valid = await verifyPassword(password, match?.user.passwordHash ?? null);

  if (!match || !valid || match.user.status !== 'active') {
    await recordFailure(match, valid, email, scope);

    throw invalidCredentials();
  }

  return match;
};

/**
 * CORE_MULTI_ORG: one address serves every organisation, so an email several of them have is
 * told apart by its password, never by the address. Answers the active accounts this password
 * opens: one signs in; several are the member's to choose between, by organisation id. Nothing
 * is said about an email before its password is right, and no account is joined to another.
 */
export const matchAccounts = async (email: string, password: string, scope: SignInScope) => {
  const rows = await accountsWith(email, scope, MAX_ACCOUNTS);
  const locked = await Promise.all(rows.map((row) => isLockedOut(row.user.orgId, row.user.id)));
  // A locked account isn't tried; with every one locked, the answer says so, as for one account.
  const open = rows.filter((_, index) => !locked[index]);

  if (rows.length > 0 && open.length === 0) throw lockedOut();

  // An unknown email takes as long as a known one.
  if (open.length === 0) await verifyPassword(password, null);

  const checked = await Promise.all(
    open.map(async (row) => ({
      row,
      valid: await verifyPassword(password, row.user.passwordHash),
    })),
  );

  const matches = checked.flatMap(({ row, valid }) =>
    valid && row.user.status === 'active' ? [row] : [],
  );

  if (matches.length > 0) return matches;

  // Only a sign-in that opened nothing counts against the accounts it tried.
  await Promise.all(
    open.length > 0
      ? checked.map(({ row, valid }) => recordFailure(row, valid, email, scope))
      : [recordFailure(undefined, false, email, scope)],
  );

  throw invalidCredentials();
};
