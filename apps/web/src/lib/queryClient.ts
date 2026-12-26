import { hashKey, MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError, orpc } from '@erxes/core-contract/client';
import { isSignedOut } from '~/modules/auth/session';
import { keepFirstPageOnLeave } from './cursorList';

const SESSION_KEY = orpc.auth.me.queryKey();

/**
 * Checks the sign-in again. When it has ended, the app shows sign-in on this
 * page, and the member is back on it once they sign in, instead of a page of
 * errors that only a reload fixes.
 */
export const recheckSession = () =>
  queryClient.invalidateQueries({ queryKey: SESSION_KEY, exact: true });

/**
 * Any call core refuses with "sign in to continue", or with "this organisation is no longer
 * yours" on a page under `/o/<orgId>/` (the session check itself excepted): the session check
 * then shows sign-in or the organisation's end.
 */
const onRefused = (error: Error, queryHash?: string) => {
  // Closed while somebody works in it: the plan's next answer shows that instead of the page.
  if (isApiError(error, 'ORGANIZATION_DISABLED')) {
    void queryClient.invalidateQueries({ queryKey: orpc.saas.plan.key() });
  }

  const ended = isSignedOut(error) || isApiError(error, 'WORKSPACE_UNAVAILABLE');

  if (ended && queryHash !== hashKey(SESSION_KEY)) void recheckSession();
};

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => onRefused(error, query.queryHash) }),
  mutationCache: new MutationCache({ onError: (error) => onRefused(error) }),
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

const STARTS_WITH = [
  orpc.auth.me,
  orpc.workspaces.list,
  orpc.personal.get,
  orpc.plugins.list,
  orpc.saas.plan,
  orpc.license.status,
  orpc.extensions.slots,
  orpc.favorites.list,
  orpc.supportAccess.settings,
  orpc.views.list,
];

// What the page starts with (`beginWithStart`) isn't asked for again as the parts that show it appear.
for (const part of STARTS_WITH) queryClient.setQueryDefaults(part.key(), { staleTime: 60_000 });

// What the member may do and use is asked again once the page hears the live stream, which opens
// after the start's answer. No topic of the stream names these.
for (const part of [orpc.auth.me, orpc.plugins.list, orpc.saas.plan])
  queryClient.setQueryDefaults(part.queryKey(), { meta: { live: [] } });

// A paged list nothing shows keeps one page, so showing it again refetches one.
keepFirstPageOnLeave(queryClient);
