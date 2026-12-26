import { createContext, type ReactNode, use, useEffect } from 'react';

/** The host's side of the branch picked in erxes's top bar. */
export type TBranchHost = {
  /** The picked branch and the ones under it; undefined for all branches. */
  branchIds?: string[];
  /** A screen here leaves out other branches' records now. */
  narrows: boolean;
  /**
   * Called while a screen that follows the branch shows; the function it returns, when it goes.
   * `narrows` is false while the list's own filter has a branch, which wins.
   */
  follow: (narrows: boolean) => () => void;
  showAll: () => void;
};

const BranchContext = createContext<TBranchHost | null>(null);

/** Gives screens the branch picked in erxes's top bar. Web mounts it, plugins don't. */
export const BranchProvider = ({ host, children }: { host: TBranchHost; children: ReactNode }) => (
  <BranchContext value={host}>{children}</BranchContext>
);

/** The host's branch, for the list's own parts; null outside erxes. */
export const useBranchHost = () => use(BranchContext);

/** `useTopBarBranch`, while `follows`; `narrows` is false when something else picks the branch. */
export const useFollowedBranch = (follows: boolean, narrows: boolean) => {
  const host = use(BranchContext);
  const follow = host?.follow;

  useEffect(() => (follows ? follow?.(narrows) : undefined), [follow, follows, narrows]);

  return follows && narrows ? host?.branchIds : undefined;
};

/**
 * The branch picked in erxes's top bar, for a dashboard or report.
 * The ids are the branch's and those of the ones under it; undefined for all branches, and
 * outside erxes. The bar offers the choice while the screen is mounted (and `follows`, for a
 * screen that only sometimes shows a branch's records). A list follows it with
 * `useListFilterParams({ branch: 'subject.branchId' })` instead.
 */
export const useTopBarBranch = (follows = true) => useFollowedBranch(follows, true);
