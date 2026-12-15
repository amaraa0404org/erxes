import type { coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import { recordAudit } from '~/modules/audit/audit.service';
import {
  caller,
  db,
  organizations,
  requestOrgId,
  roles,
  runAs,
  users,
  withOrg,
} from '@erxes/core-db';
import { effectivePermissions } from '~/modules/roles/roles.service';
import { twoFactorChallenge } from './twoFactor.service';
import { and, eq, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { hashPassword, isCurrentPasswordHash } from '~/lib/crypto';
import { asMember } from './account.service';
import {
  type Account,
  checkAccount,
  invalidCredentials,
  matchAccounts,
  type SignInScope,
} from './signInAccounts';

type SignInInput = InferContractRouterInputs<typeof coreContract>['auth']['signIn'];

/** `acme.erxes.io` → `acme`; plain hosts (localhost, IPs) name no organisation. */
export const subdomainFromHost = (host?: string): string | undefined => {
  const name = (host ?? '').split(':')[0]?.toLowerCase() ?? '';

  if (!name.includes('.') || /^\d+(\.\d+){3}$/.test(name)) {
    return undefined;
  }

  return name.split('.')[0] || undefined;
};

/**
 * The organisation a sign-in names. CORE_MULTI_ORG: its id or subdomain as given, since one
 * address serves every organisation. Otherwise the subdomain given, then the address's, then
 * DEFAULT_SUBDOMAIN.
 */
const scopeOf = (input: SignInInput, host: string | undefined): SignInScope => {
  if (input.organizationId) {
    if (!config.auth.multiOrg) {
      throw fail('NOT_ENABLED', 'Signing in by organisation id needs CORE_MULTI_ORG');
    }

    return { organizationId: input.organizationId };
  }

  const given = input.subdomain?.trim().toLowerCase();

  const subdomain = config.auth.multiOrg
    ? given
    : given || subdomainFromHost(host) || config.auth.defaultSubdomain;

  return subdomain ? { subdomain } : undefined;
};

/**
 * A password stored in an older format (core's scrypt, old erxes' bcrypt) is
 * re-saved as argon2id once it has been checked. A password changed meanwhile
 * stays as it is.
 */
const upgradePasswordHash = async (user: Account['user'], password: string) => {
  const stored = user.passwordHash;

  if (stored === null || isCurrentPasswordHash(stored)) return;

  const passwordHash = await hashPassword(password);

  await withOrg(user.orgId, (tx) =>
    tx
      .update(users)
      .set({ passwordHash })
      .where(and(eq(users.id, user.id), eq(users.passwordHash, stored))),
  );
};

/**
 * Checks email + password in one organisation (`scopeOf`). With none named, it is the only
 * organisation that has this email; under CORE_MULTI_ORG, the only one this password opens, and
 * when it opens several, the answer lists just those to choose from by `organizationId`. Every
 * failure answers the same, so the response never tells whether an email exists.
 */
export const signIn = async (input: SignInInput, host?: string) => {
  const email = input.email.trim().toLowerCase();
  const scope = scopeOf(input, host);

  const accounts = config.auth.multiOrg
    ? await matchAccounts(email, input.password, scope)
    : [await checkAccount(email, input.password, scope)];

  if (accounts.length > 1) {
    return {
      organizationRequired: true as const,
      organizations: accounts
        .map(({ organization }) => organization)
        .toSorted((a, b) => a.name.localeCompare(b.name)),
    };
  }

  const [match] = accounts;

  if (!match) throw invalidCredentials();

  await upgradePasswordHash(match.user, input.password);

  // The password was right; two-factor members still owe the second step.
  if (match.user.totpEnabledAt) {
    return {
      twoFactorRequired: true as const,
      challenge: await twoFactorChallenge(match.user.orgId, match.user.id),
    };
  }

  await recordSignedIn(match.user);

  return getSession(match.user.orgId, match.user.id);
};

export const recordSignedIn = (
  user: { id: string; orgId: string; role: string; email: string | null },
  metadata?: Record<string, unknown>,
) =>
  withOrg(user.orgId, (tx) =>
    runAs(asMember(user), () =>
      recordAudit(tx, {
        action: 'auth.signed_in',
        targetType: 'user',
        targetId: user.id,
        targetLabel: user.email,
        metadata,
      }),
    ),
  );

export const getSession = async (orgId: string, userId: string) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({
        user: users,
        organization: organizations,
        permissions: roles.permissions,
        hasPassword: sql<boolean>`${users.passwordHash} is not null`,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .where(eq(users.id, userId))
      .limit(1);

    if (!row) {
      throw fail('UNAUTHORIZED', 'Sign in to continue');
    }

    return {
      user: row.user,
      organization: row.organization,
      // Spelled out for the UI: what this member may do.
      permissions: await effectivePermissions(tx, {
        role: row.user.role,
        permissions: row.permissions,
        ...(row.user.isSupport ? { support: true } : {}),
      }),
      hasPassword: row.hasPassword,
      appearance: row.user.appearance,
    };
  });

/** The member finished the welcome steps: remembered for every browser (first time only). */
export const markOnboarded = async () => {
  const { userId } = caller('user');
  const orgId = requestOrgId();
  const tx = db();

  await tx
    .update(users)
    .set({ onboardedAt: sql`coalesce(${users.onboardedAt}, now())` })
    .where(eq(users.id, userId));

  return getSession(orgId, userId);
};
