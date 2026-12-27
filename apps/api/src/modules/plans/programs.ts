import { withSystem } from '@erxes/core-db';
import type { WorkspaceStanding } from '@erxes/plugin-sdk/standing';
import { sql } from 'drizzle-orm';
import { organizationDisabled } from './access';
import { requireOpenDoor } from './doors';
import { entitlementsOf } from './entitlements';

/**
 * `requireOpenDoor` for a program that acts as a member: an API key, a connected app or an MCP
 * client. An organisation that is gone altogether counts as deleted.
 */
export const requireOpenToPrograms = async (orgId: string) => {
  if (!organizationDisabled(await entitlementsOf(orgId))) return;

  const { rows } = await withSystem('how a closed workspace stands', (tx) =>
    tx.execute<{ standing: WorkspaceStanding | null }>(
      sql`select core_workspace_standing(${orgId}) as standing`,
    ),
  );

  requireOpenDoor(rows[0]?.standing ?? 'deleted');
};
