import { unitQueries } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { BranchProvider } from 'erxes-ui';
import { atom, getDefaultStore, useAtomValue } from 'jotai';
import { type ReactNode, useEffect, useEffectEvent } from 'react';
import { useBranchChoice } from './branchChoice';

/** A screen that follows the bar's branch; `narrows` while no branch of its own wins. */
type Follower = { narrows: boolean };

/** The screens on the page that follow the bar's branch. */
export const followersState = atom<readonly Follower[]>([]);

const store = getDefaultStore();

const follow = (narrows: boolean) => {
  const follower = { narrows };

  store.set(followersState, (all) => [...all, follower]);

  return () => store.set(followersState, (all) => all.filter((other) => other !== follower));
};

/** The picked branch; null for all, and when it was deleted since. */
export const usePickedBranch = () => {
  const { picked } = useBranchChoice();
  const { data } = useQuery({ ...unitQueries.list('branch'), enabled: picked !== null });
  const branch = data?.data.find((row) => row.id === picked);

  if (picked === null || (data && !branch)) return null;

  return {
    name: branch?.name,
    /** It and the ones under it, once they are known. */
    ids: branch
      ? (data?.data ?? []).flatMap((row) => (row.path.startsWith(branch.path) ? row.id : []))
      : [picked],
  };
};

/** Whether the workspace has branches, asked only where a screen follows them. */
export const useHasBranches = (asked: boolean) =>
  Boolean(useQuery({ ...unitQueries.list('branch'), enabled: asked }).data?.data.length);

/** Gives a page the branch picked in the top bar, and keeps it in the address of what follows it. */
export const BranchHost = ({ children }: { children: ReactNode }) => {
  const { choose, settle } = useBranchChoice();
  const followers = useAtomValue(followersState);
  const branch = usePickedBranch();
  const offered = useHasBranches(followers.length > 0);
  const settled = useEffectEvent(settle);

  // Read again here: a page on its way out has let go by now, and its address is the next one's.
  useEffect(() => {
    if (offered && store.get(followersState).length) settled();
  });

  return (
    <BranchProvider
      host={{
        branchIds: branch?.ids,
        narrows: branch !== null && followers.some(({ narrows }) => narrows),
        follow,
        showAll: () => choose(null),
      }}
    >
      {children}
    </BranchProvider>
  );
};
