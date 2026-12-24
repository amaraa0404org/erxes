import { accountLogins, organizations, roles, users, withAccount, withOrg } from '@erxes/core-db';
import { and, eq, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { config } from '~/config';
import { SESSION_COOKIE, sessionCookieOptions } from '~/http/cookies';
import { fail } from '~/http/errors';
import { memberOf } from '~/http/members';
import { workspaceUnavailable } from '~/http/linkedOrg';
import { signJwt, verifyJwt } from '~/lib/signing';
import { httpOf, type CoreContext } from '~/orpc';
import { resolveMyAccount, type PersonalSession } from '../profile/personalAccount';
import { workspacesOf } from '../workspaces/links';

interface Person {
  accountId: string;
  email: string;
  home?: PersonalSession;
  version: number;
}

declare global {
  namespace Express {
    interface Request {
      personal?: Person;
    }
  }
}

const options = { typ: 'erxes-account+jwt', audience: 'erxes-account' };
const claims = z.object({ sub: z.string().min(1), sv: z.int(), exp: z.number() });
const unauthorized = () => fail('UNAUTHORIZED', 'Sign in to continue');

export const registrationOpen = () =>
  config.auth.multiOrg && config.auth.registration && config.setup.enabled;

export const issueAccount = async (context: CoreContext, accountId: string, version: number) => {
  const { req, res } = httpOf(context);

  const token = await signJwt(
    { sv: version },
    { ...options, subject: accountId, expiresInSeconds: config.auth.sessionHours * 3600 },
  );

  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(req));
};

export const personOf = (context: CoreContext) => {
  const person = httpOf(context).req.personal;

  if (!config.auth.multiOrg || !person) throw unauthorized();

  return person;
};

export const readLogin = async (accountId: string, version: number) => {
  const [login] = await withAccount(accountId, (tx) =>
    tx.select().from(accountLogins).where(eq(accountLogins.sessionVersion, version)).limit(1),
  );

  if (!login) throw unauthorized();

  return login;
};

export const accountCookie = async (token: string) => {
  if (!config.auth.multiOrg) return null;
  const claim = await verifyJwt(token, claims, options).catch(() => null);

  if (!claim) return null;
  const row = await readLogin(claim.sub, claim.sv);

  return { accountId: row.accountId, email: row.email, version: claim.sv };
};

export const legacyPerson = async (home: PersonalSession) => {
  const member = await memberOf(home.orgId, home.userId, home.sessionVersion);

  if (!member || member.support) throw unauthorized();

  const [row] = await withOrg(home.orgId, (tx) =>
    tx
      .select({ email: users.email })
      .from(users)
      .innerJoin(organizations, eq(users.orgId, organizations.id))
      .where(
        and(eq(users.id, home.userId), eq(users.kind, 'member'), isNull(organizations.deletedAt)),
      )
      .limit(1),
  );

  if (!row?.email) throw unauthorized();
  const { accountId } = await resolveMyAccount(home);

  return { home, accountId, email: row.email, version: home.sessionVersion };
};

type Grant = (typeof accountLogins.$inferSelect)['grants'][number];

const activeGrant = async (grant: Grant) => {
  const [row] = await withOrg(grant.orgId, (tx) =>
    tx
      .select({
        orgId: organizations.id,
        name: organizations.name,
        role: roles.name,
        userId: users.id,
      })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .innerJoin(roles, and(eq(roles.orgId, users.orgId), eq(roles.key, users.role)))
      .where(
        and(
          eq(users.id, grant.userId),
          eq(users.sessionVersion, grant.version),
          eq(users.status, 'active'),
          eq(users.canSignIn, true),
          eq(users.kind, 'member'),
          eq(users.isSupport, false),
          isNull(organizations.deletedAt),
        ),
      )
      .limit(1),
  );

  return row;
};

export const accessible = async (person: Person) => {
  if (person.home) {
    const fresh = await legacyPerson(person.home);

    if (fresh.accountId !== person.accountId) throw unauthorized();

    return workspacesOf(person.home);
  }

  const login = await readLogin(person.accountId, person.version);
  const rows = await Promise.all(login.grants.map(activeGrant));

  return rows.flatMap((row) => (row ? [row] : []));
};

export const accountMember = async (req: Request, person: Person, target?: string) => {
  const { grants } = await readLogin(person.accountId, person.version);
  const first = target ? null : (await accessible(person))[0];
  const candidate = target ? grants.find((g) => g.orgId === target) : undefined;
  const grant = target ? candidate : grants.find((g) => g.orgId === first?.orgId);

  if (!grant || !(await activeGrant(grant))) throw workspaceUnavailable();
  const member = await memberOf(grant.orgId, grant.userId, grant.version);

  if (!member || member.support) throw workspaceUnavailable();
  req.sessionVersion = grant.version;
  req.personal = person;
  req.log.setBindings({ orgId: grant.orgId, actorId: grant.userId });

  return { caller: member, orgId: grant.orgId };
};
