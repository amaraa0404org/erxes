import { files, requestOrgId, withSystem } from '@erxes/core-db';
import { ORG_QUERY } from '@erxes/core-contract/workspacePaths';
import { and, eq } from 'drizzle-orm';
import type { Request } from 'express';
import { config } from '~/config';
import { membersOfSession } from '~/http/auth';
import { orgOfCall } from '~/http/requestedOrg';

/** The workspace that has the file, where this browser's person is in it. */
const workspaceWith = async (req: Request, fileId: string) => {
  const [file] = await withSystem('the workspace of a file link', (tx) =>
    tx
      .select({ orgId: files.orgId })
      .from(files)
      .where(and(eq(files.id, fileId), eq(files.status, 'ready')))
      .limit(1),
  );

  if (!file) return undefined;

  return (await membersOfSession(req)).find(({ orgId }) => orgId === file.orgId)?.orgId;
};

/**
 * The address of a file in another workspace of this person's, for a link that names none and
 * doesn't say which page it is from: one somebody copied, or that opens in a tab of its own.
 */
export const addressElsewhere = async (req: Request, fileId: string) => {
  if (!config.auth.multiOrg || req.headers.authorization || orgOfCall(req)) return null;

  const orgId = await workspaceWith(req, fileId);

  if (!orgId || orgId === requestOrgId()) return null;

  const query = new URLSearchParams(req.originalUrl.split('?')[1]);

  query.set(ORG_QUERY, orgId);

  return `${req.baseUrl}${req.path}?${query.toString()}`;
};
