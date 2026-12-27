import { scopedOrgId } from '@erxes/core-db';
import { bindings } from './platform';

/**
 * Counts something that failed in an organisation, where the server keeps such counts. `path` is
 * the procedure, route or queue as the code names it: never an address somebody called, nor
 * anything from the call.
 */
export const countFailure = (path: string, code: string, orgId = scopedOrgId()) => {
  if (orgId) bindings().countFailure?.({ orgId, path, code });
};
