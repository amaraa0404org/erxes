import { FRONT_HEADER } from '@erxes/core-contract/workspacePaths';
import { caller, organizations, perHost, scopedOrgId, withOrg } from '@erxes/core-db';
import { and, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import { logger } from '~/logger';

/** Written once an hour, however busy the workspace is. */
const EVERY_MS = 60 * 60_000;

/** When it wasn't written: the workspace was closed, or the database didn't answer. */
const AGAIN_MS = 60_000;

/** From when on this server writes each workspace's again. */
const due = perHost(() => new Map<string, number>());

/** A member at their screen: not a key, an app or an agent acting for one, nor erxes support. */
const isMember = () => {
  const who = caller();

  return (
    who.type === 'user' &&
    !who.apiKeyId &&
    !who.via &&
    !who.support &&
    !who.assistant &&
    !who.onBehalfOf
  );
};

/** Writes that it is used now, unless another server just did or it is closed; says what stands. */
const write = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    await tx
      .update(organizations)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          eq(organizations.id, orgId),
          sql`core_workspace_open(${organizations.id})`,
          or(
            isNull(organizations.lastUsedAt),
            lt(organizations.lastUsedAt, sql`now() - interval '1 hour'`),
          ),
        ),
      );

    const [org] = await tx
      .select({ lastUsedAt: organizations.lastUsedAt })
      .from(organizations)
      .where(eq(organizations.id, orgId));

    return org?.lastUsedAt?.getTime() ?? 0;
  });

/**
 * Notes that a member uses the workspace. Only calls from a page they are in count: a tab left open
 * asks for news day and night. Nobody waits for it.
 */
export const noteLastUse: RequestHandler = (req, _res, next) => {
  const orgId = scopedOrgId();
  const from = due.get();
  const now = Date.now();

  if (orgId && req.get(FRONT_HEADER) && isMember() && now >= (from.get(orgId) ?? 0)) {
    from.set(orgId, now + AGAIN_MS);
    write(orgId)
      .then((at) => from.set(orgId, Math.max(at + EVERY_MS, now + AGAIN_MS)))
      .catch((error: unknown) => {
        logger.warn({ org: orgId, err: error }, 'could not note that a workspace is used');
      });
  }

  next();
};
