import type { Request } from 'express';
import { fail } from '~/http/errors';

export const workspaceUnavailable = () =>
  fail('WORKSPACE_UNAVAILABLE', 'This organisation is not available in this session');

/**
 * The organisation a request asks to act in: `X-Erxes-Org`, or `erxesOrg` in the query where a
 * header can't be set (EventSource, file links). Both, differing, or a repeated query: refused.
 */
export const requestedOrg = (req: Request) => {
  const query: unknown = req.query.erxesOrg;

  if (query !== undefined && typeof query !== 'string') throw workspaceUnavailable();

  const asked = [req.get('x-erxes-org'), query].flatMap((value) => value?.trim() || []);

  const [org, ...others] = new Set(asked);

  // Ids are letters, digits, `_` and `-`: anything else names no workspace.
  if (others.length || (org && !/^[\w-]+$/.test(org))) throw workspaceUnavailable();

  return org;
};
