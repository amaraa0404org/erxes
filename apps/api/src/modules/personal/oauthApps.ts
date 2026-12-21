import {
  apiKeys,
  oauthClients,
  oauthRefreshTokens,
  plugins,
  runAs,
  users,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { fail } from '~/http/errors';
import { recordAudit } from '../audit/audit.service';
import { asMember } from '../auth/account.service';
import { accessible, type personOf } from './session';

type Person = ReturnType<typeof personOf>;

interface RawFamily {
  familyId: string;
  orgId: string;
  orgName: string;
  clientId: string;
  scope: string;
  createdAt: Date;
  expiresAt: Date;
}

const fallbackClientName = (clientId: string) => {
  const parsed = URL.parse(clientId);

  return parsed?.hostname || clientId;
};

const resolveGlobalClientNames = async (clientIds: string[]) => {
  const names = new Map<string, string>();

  if (clientIds.length === 0) return names;

  await withSystem('oauth client names', async (tx) => {
    const [pluginRows, clientRows] = await Promise.all([
      tx
        .select({ name: plugins.name, manifest: plugins.manifest })
        .from(plugins)
        .where(inArray(plugins.name, clientIds)),
      tx
        .select({ id: oauthClients.id, name: oauthClients.name })
        .from(oauthClients)
        .where(inArray(oauthClients.id, clientIds)),
    ]);

    for (const row of pluginRows) names.set(row.name, row.manifest?.title ?? row.name);

    for (const row of clientRows) names.set(row.id, row.name);
  });

  return names;
};

const workspaceFamilies = async (space: {
  orgId: string;
  name: string;
  userId: string;
}): Promise<{ orgId: string; families: RawFamily[]; orgAppNames: Map<string, string> }> =>
  withOrg(space.orgId, async (tx) => {
    const [member] = await tx
      .select({ sessionVersion: users.sessionVersion, status: users.status })
      .from(users)
      .where(eq(users.id, space.userId))
      .limit(1);

    if (member?.status !== 'active') {
      return { orgId: space.orgId, families: [], orgAppNames: new Map() };
    }

    const active = await tx
      .select({
        familyId: oauthRefreshTokens.familyId,
        clientId: oauthRefreshTokens.clientId,
        scope: oauthRefreshTokens.scope,
        createdAt: oauthRefreshTokens.createdAt,
        expiresAt: oauthRefreshTokens.expiresAt,
      })
      .from(oauthRefreshTokens)
      .where(
        and(
          eq(oauthRefreshTokens.userId, space.userId),
          eq(oauthRefreshTokens.sessionVersion, member.sessionVersion),
          isNull(oauthRefreshTokens.revokedAt),
          isNull(oauthRefreshTokens.usedAt),
          gt(oauthRefreshTokens.expiresAt, sql`now()`),
        ),
      );

    if (active.length === 0) return { orgId: space.orgId, families: [], orgAppNames: new Map() };

    const grouped = new Map<string, RawFamily>();

    for (const row of active) {
      const existing = grouped.get(row.familyId);

      if (!existing) {
        grouped.set(row.familyId, {
          familyId: row.familyId,
          orgId: space.orgId,
          orgName: space.name,
          clientId: row.clientId,
          scope: row.scope,
          createdAt: row.createdAt,
          expiresAt: row.expiresAt,
        });
      } else {
        if (row.createdAt < existing.createdAt) existing.createdAt = row.createdAt;

        if (row.expiresAt > existing.expiresAt) existing.expiresAt = row.expiresAt;
      }
    }

    const clientIds = [...new Set(active.map((row) => row.clientId))];

    const appRows = await tx
      .select({ id: apiKeys.id, name: apiKeys.name })
      .from(apiKeys)
      .where(and(eq(apiKeys.type, 'oauth'), inArray(apiKeys.id, clientIds)));

    return {
      orgId: space.orgId,
      families: [...grouped.values()],
      orgAppNames: new Map(appRows.map((row) => [row.id, row.name])),
    };
  });

/** Lists active OAuth and MCP sessions granted by this person across all accessible workspaces. */
export const listAuthorizedApps = async (person: Person) => {
  const spaces = await accessible(person);
  const perSpace = await Promise.all(spaces.map((space) => workspaceFamilies(space)));
  const allFamilies = perSpace.flatMap((entry) => entry.families);
  const orgNamesByOrg = new Map(perSpace.map((entry) => [entry.orgId, entry.orgAppNames]));

  const globalNames = await resolveGlobalClientNames([
    ...new Set(allFamilies.map((family) => family.clientId)),
  ]);

  return allFamilies
    .map((family) => ({
      ...family,
      clientName:
        orgNamesByOrg.get(family.orgId)?.get(family.clientId) ??
        globalNames.get(family.clientId) ??
        fallbackClientName(family.clientId),
    }))
    .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
};

/** Revokes an authorized OAuth/MCP refresh-token family granted by this person in `organizationId`. */
export const revokeAuthorizedApp = async (
  person: Person,
  input: { organizationId: string; familyId: string },
) => {
  const space = (await accessible(person)).find((s) => s.orgId === input.organizationId);

  if (!space) throw fail('NOT_FOUND', 'Authorized app not found');

  await withOrg(input.organizationId, async (tx) => {
    const revoked = await tx
      .update(oauthRefreshTokens)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(oauthRefreshTokens.familyId, input.familyId),
          eq(oauthRefreshTokens.userId, space.userId),
          isNull(oauthRefreshTokens.revokedAt),
        ),
      )
      .returning({ id: oauthRefreshTokens.id, clientId: oauthRefreshTokens.clientId });

    const [first] = revoked;

    if (!first) throw fail('NOT_FOUND', 'Authorized app not found');

    const [member] = await tx
      .select({ id: users.id, role: users.role, email: users.email })
      .from(users)
      .where(eq(users.id, space.userId))
      .limit(1);

    if (member) {
      await runAs(asMember(member), () =>
        recordAudit(tx, {
          action: 'auth.app_revoked',
          targetType: 'oauth',
          targetId: input.familyId,
          targetLabel: first.clientId,
        }),
      );
    }
  });
};
