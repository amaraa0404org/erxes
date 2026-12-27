import { parseAsBoolean, parseAsString, useQueryStates } from 'nuqs';
import { paths } from '~/lib/paths';

/**
 * `?delete=<orgId>` opens the question on a page that has `DeleteWorkspace`; `proved` once they went
 * to the sign-in server to show it is them.
 */
export const useDeleteLink = () =>
  useQueryStates({ delete: parseAsString, proved: parseAsBoolean }, { history: 'replace' });

/** The question on the person's own page: a workspace that is closed doesn't open to ask it. */
export const deleteAddress = (orgId: string) =>
  `${paths.personal.workspaces}?delete=${encodeURIComponent(orgId)}`;
