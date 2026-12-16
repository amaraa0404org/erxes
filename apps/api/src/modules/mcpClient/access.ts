import type { IntegrationScope } from '@erxes/core-contract';
import { caller, mcpServers } from '@erxes/core-db';
import { and, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import { organizationOnly } from '../integrations/scopes';
import { can } from '~/http/access';
import { fail } from '~/http/errors';

export const MCP_PERMISSION = 'assistant.manage';

const member = () => caller('user');

const managesOrgConnectors = () => can(member(), MCP_PERMISSION);

export const listedServers = (): SQL | undefined =>
  organizationOnly()
    ? isNull(mcpServers.ownerId)
    : or(isNull(mcpServers.ownerId), eq(mcpServers.ownerId, member().userId));

export const reachableServers = (): SQL | undefined => {
  const who = member();
  const active = eq(mcpServers.status, 'active');

  if (who.key) {
    return who.key.mcpServers.length
      ? and(active, isNull(mcpServers.ownerId), inArray(mcpServers.id, [...who.key.mcpServers]))
      : sql`false`;
  }

  return and(active, listedServers());
};

export const editableSql = () => {
  const { userId } = member();

  if (organizationOnly())
    return managesOrgConnectors()
      ? sql<boolean>`${mcpServers.ownerId} is null`
      : sql<boolean>`false`;

  return managesOrgConnectors()
    ? sql<boolean>`(${mcpServers.ownerId} is null or ${mcpServers.ownerId} = ${userId})`
    : sql<boolean>`(${mcpServers.ownerId} is not null and ${mcpServers.ownerId} = ${userId})`;
};

export const ownerFor = (scope: IntegrationScope) => {
  const who = member();

  if (who.key) throw fail('NOT_ALLOWED', 'A key cannot add MCP connectors');

  if (scope === 'personal') {
    if (organizationOnly()) throw fail('NOT_ALLOWED', 'Use Profile for personal connections');

    return who.userId;
  }

  if (!managesOrgConnectors()) {
    throw fail('NOT_ALLOWED', "Your role doesn't allow this", { permission: MCP_PERMISSION });
  }

  return null;
};

export const ensureEditable = (row: { ownerId: string | null }) => {
  const mine = !organizationOnly() && row.ownerId !== null && row.ownerId === member().userId;

  if (mine || (row.ownerId === null && managesOrgConnectors())) return;

  throw fail('NOT_ALLOWED', "Your role doesn't allow this", { permission: MCP_PERMISSION });
};
