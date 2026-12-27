import type { WorkspaceStanding } from '@erxes/plugin-sdk/standing';
import { getTableName, sql, type Table } from 'drizzle-orm';
import { fail } from '~/http/errors';

/** How the organisation of a row stands, for the lookup that finds whose call it is. */
export const standingOf = (rows: Table) =>
  sql<WorkspaceStanding>`core_workspace_standing(${sql.identifier(getTableName(rows))}.org_id)`;

/**
 * Refuses a call from outside erxes while its organisation is closed: 503 with `Retry-After` while
 * it is paused, 410 once deleted, and a page where a browser asked for one (`answerError`).
 */
export const requireOpenDoor = (standing: WorkspaceStanding) => {
  if (standing === 'paused') throw fail('WORKSPACE_PAUSED', 'This workspace is closed for now');

  if (standing === 'deleted') throw fail('WORKSPACE_GONE', 'This workspace was deleted');
};
