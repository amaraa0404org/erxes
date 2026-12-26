import type { Favorite } from '@erxes/core-contract';
import { type CoreQueryUtils, messageOf, orpc } from '@erxes/core-contract/client';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { withoutBranch } from '~/modules/branch/branchAddress';
import {
  forgetRefusedWorkspace,
  useForgetRefused,
  type WorkspaceTarget,
} from '~/modules/workspaces/crossWorkspace';

/** Where the member is, as a favorite stores it: the path and its query. */
export const useCurrentPath = () => {
  const { pathname, search } = useLocation();

  return `${pathname.replace(/\/+$/, '') || '/'}${withoutBranch(search)}`;
};

const favoritesQuery = (api: CoreQueryUtils) =>
  api.favorites.list.queryOptions({ staleTime: 60_000 });

/**
 * The member's favorites, in their order, and what changes them: in this tab's organisation,
 * or in `target`'s through its own client. Each change puts the list it gets back in place,
 * so the star and the lists follow at once.
 */
export const useFavorites = (target?: WorkspaceTarget) => {
  const { t } = useTranslation('common', { keyPrefix: 'favorites' });
  const { toast } = useToast();
  const client = useQueryClient();
  const api = target?.api ?? orpc;
  const listKey = api.favorites.list.queryKey();

  const favorites = useQuery(favoritesQuery(api)).data?.data;

  const put = (change: (rows: Favorite[]) => Favorite[]) =>
    client.setQueryData(listKey, (list) => list && { data: change(list.data) });

  const onError = (error: Error) => {
    // An organisation that no longer lets this session in leaves the list instead.
    if (target && forgetRefusedWorkspace(client, target.orgId, error)) return;

    toast({
      variant: 'destructive',
      title: t('failed', 'Favorites not saved'),
      description: messageOf(error),
    });
    void client.invalidateQueries({ queryKey: listKey });
  };

  const add = useMutation(
    api.favorites.add.mutationOptions({
      onSuccess: (row) =>
        put((rows) =>
          [...rows.filter(({ id }) => id !== row.id), row].toSorted(
            (a, b) => a.position - b.position,
          ),
        ),
      onError,
    }),
  );

  const rename = useMutation(
    api.favorites.rename.mutationOptions({
      onSuccess: (row) => put((rows) => rows.map((each) => (each.id === row.id ? row : each))),
      onError,
    }),
  );

  const remove = useMutation(
    api.favorites.remove.mutationOptions({
      onMutate: ({ id }) => put((rows) => rows.filter((row) => row.id !== id)),
      onError,
    }),
  );

  const reorder = useMutation(
    api.favorites.reorder.mutationOptions({
      onMutate: ({ ids }) =>
        put((rows) => ids.flatMap((id) => rows.filter((row) => row.id === id))),
      onSuccess: (list) => client.setQueryData(listKey, list),
      onError,
    }),
  );

  return { favorites: favorites ?? [], add, rename, remove, reorder };
};

/** A favorite and the organisation it was starred in. */
export interface WorkspaceFavorite {
  favorite: Favorite;
  target: WorkspaceTarget;
}

/**
 * Every organisation's favorites, this tab's first, each with its organisation. One that
 * refuses this session leaves the list. Empty while `targets` is null.
 */
export const useWorkspaceFavorites = (targets: WorkspaceTarget[] | null) => {
  const list = targets ?? [];
  const queries = useQueries({ queries: list.map(({ api }) => favoritesQuery(api)) });

  useForgetRefused(list.map(({ orgId }, index) => ({ orgId, error: queries[index]?.error })));

  return list.flatMap((target, index): WorkspaceFavorite[] =>
    (queries[index]?.data?.data ?? []).map((favorite) => ({ favorite, target })),
  );
};
