/** The query parameter that holds the top bar's branch on a screen that follows it. */
export const BRANCH_PARAM = 'inBranch';

/** An address's query without the branch, for places that come back to a page as it is now. */
export const withoutBranch = (search: string) => {
  const query = new URLSearchParams(search);

  if (!query.has(BRANCH_PARAM)) return search;

  query.delete(BRANCH_PARAM);

  return query.size ? `?${query}` : '';
};
