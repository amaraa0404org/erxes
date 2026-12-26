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

/**
 * How long an answer does for every part of a page that asks the same. The parts of a page appear
 * one after another, and each would ask again.
 */
const FRESH = 5000;

/** When somebody last saved something here: an answer from before may not show it. */
let savedAt = 0;

const noteSaved = () => {
  savedAt = Date.now();
};

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error, query) => onRefused(error, query.queryHash) }),
  // Both run before the save's own `onSuccess` or `onError`, which may open the next page.
  mutationCache: new MutationCache({
    onSuccess: noteSaved,
    onError: (error) => {
      noteSaved();
      onRefused(error);
    },
  }),
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: ({ state }) => (state.dataUpdatedAt > savedAt ? FRESH : 0),
    },
  },
});

// A paged list nothing shows keeps one page, so showing it again refetches one.
keepFirstPageOnLeave(queryClient);
