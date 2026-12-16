import { PluginSearchResults } from '@erxes/core-contract/values';
import { orpc } from '@erxes/core-contract/client';
import { keepPreviousData, skipToken, useQueries, useQuery } from '@tanstack/react-query';
import { pluginJson } from 'erxes-ui';
import { useDebounce } from 'use-debounce';
import { useForgetRefused, type WorkspaceTarget } from '~/modules/workspaces/crossWorkspace';

/** Fewer characters match too much to be useful. */
const MIN_LENGTH = 2;

/** Hits per group, core's and each plugin's. */
const GROUP_SIZE = 5;

/** The installed plugins' search routes, from the manifests web already loaded. */
const usePluginSources = () =>
  useQuery(
    orpc.plugins.list.queryOptions({
      staleTime: Infinity,
      retry: false,
      select: ({ data }) =>
        data.flatMap(({ name, manifest, installation }) =>
          installation?.status === 'active'
            ? (manifest?.search ?? []).map((source) => ({ plugin: name, ...source }))
            : [],
        ),
    }),
  ).data ?? [];

/** The text to search for once typing pauses (`q`, empty while too short), and whether it has. */
export const useSearchText = (text: string) => {
  const [debounced] = useDebounce(text.trim(), 250);

  return {
    q: debounced.length >= MIN_LENGTH ? debounced : '',
    /** Still waiting for the pause after typing. */
    typing: text.trim() !== debounced,
  };
};

/**
 * Core's matches and each plugin's, for the text typed (after a pause). Each
 * source loads and fails on its own, so a slow or broken plugin never hides
 * the rest. With `here` false (another organisation picked) this tab's sources wait.
 */
export const useGlobalSearch = (text: string, here = true) => {
  const { q, typing } = useSearchText(text);
  const ask = here ? q : '';
  const sources = usePluginSources();

  const core = useQuery(
    orpc.search.global.queryOptions({
      input: ask ? { q: ask, limit: GROUP_SIZE } : skipToken,
      placeholderData: keepPreviousData,
    }),
  );

  const plugins = useQueries({
    queries: sources.map((source) => ({
      queryKey: ['plugin-search', source.plugin, source.path, ask],
      queryFn: ask
        ? () =>
            pluginJson(
              source.plugin,
              `${source.path}?${new URLSearchParams({ q: ask, limit: String(GROUP_SIZE) })}`,
              PluginSearchResults,
            )
        : skipToken,
      placeholderData: keepPreviousData,
      retry: false,
    })),
  });

  return {
    q,
    typing,
    core,
    plugins: sources.flatMap((source, index) => {
      const query = plugins[index];

      return query ? [{ ...source, query }] : [];
    }),
  };
};

/**
 * Core's matches in each of `targets`, other organisations, through that organisation's own
 * client. Plugins answer in this tab's organisation only, so their records aren't searched there.
 */
export const useWorkspaceSearch = (q: string, targets: WorkspaceTarget[]) => {
  const queries = useQueries({
    queries: targets.map(({ api }) =>
      api.search.global.queryOptions({
        input: q ? { q, limit: GROUP_SIZE } : skipToken,
        placeholderData: keepPreviousData,
        retry: false,
      }),
    ),
  });

  useForgetRefused(targets.map(({ orgId }, index) => ({ orgId, error: queries[index]?.error })));

  return targets.flatMap((target, index) => {
    const query = queries[index];

    return query ? [{ target, query }] : [];
  });
};
