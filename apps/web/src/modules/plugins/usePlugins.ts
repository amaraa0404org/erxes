import { type UseQueryResult, useQueries, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { Plugin } from '@erxes/core-contract';
import { orpc } from '@erxes/core-contract/client';
import { pluginBasePath } from './pluginConfig';
import { hostedPlugin } from './hostedPlugin';
import { outlinedConfig } from './outlinedPlugin';
import { loadPlugin, parsePluginRemotes, type PluginRemote } from './remotes';
import type { LoadedPlugin } from './types';

const LOCAL_REMOTES = parsePluginRemotes();

/** Which plugins' code a part of a page needs. */
type PluginsToLoad = (remote: PluginRemote) => boolean;

/** Their names, icons and apps are enough. */
const NO_CODE: PluginsToLoad = () => false;

/** Something every plugin may add to: a customer's page, the integrations. */
export const EVERY_PLUGIN: PluginsToLoad = () => true;

/** Those whose manifest doesn't tell what they have: only their code does. */
export const UNTOLD_PLUGINS: PluginsToLoad = ({ outline }) => !outline;

/** Those to load once the first page is there, whatever it is. */
export const AFTER_THE_PAGE: PluginsToLoad = ({ outline }) =>
  !outline || outline.everyPage === true;

/** Those with a report. */
export const WITH_REPORTS: PluginsToLoad = ({ outline }) => !outline || !!outline.reports?.length;

/** The plugins called `names`; a local build of one not installed here has no name, so it counts. */
export const pluginsNamed =
  (names: (string | undefined)[]): PluginsToLoad =>
  ({ plugin }) =>
    plugin === undefined || names.includes(plugin);

const opens = (pathname: string) => (path: string) =>
  `${pathname}/`.startsWith(`${pluginBasePath(path)}/`);

/**
 * The plugin whose app is at `pathname`. While no manifest says so, the one of that name that
 * doesn't tell (most have their app at their name), else all that don't.
 */
const pluginAt = (remotes: PluginRemote[], pathname: string): PluginsToLoad => {
  const at =
    remotes.find(({ outline }) => outline?.apps.some(({ path }) => opens(pathname)(path))) ??
    remotes.find(({ outline, plugin }) => !outline && plugin && opens(pathname)(plugin));

  return at ? ({ name }) => name === at.name : UNTOLD_PLUGINS;
};

// Module scope, so React Query keeps the combined result between renders.
const loadedPlugins = (results: UseQueryResult<LoadedPlugin | null>[]) =>
  results.map(({ data }) => data);

// Module scope too, so React Query runs it once per answer.
const hostedPlugins = ({ data }: { data: Plugin[] }) => data.flatMap(hostedPlugin);

const installedRemotes = ({ data }: { data: Plugin[] }) =>
  data.flatMap(({ name, manifest, installation, publisher }): PluginRemote[] =>
    installation?.status === 'active' && manifest?.ui && !publisher
      ? [
          {
            name: manifest.ui.remote,
            entry: manifest.ui.entry,
            plugin: name,
            extends: manifest.extends,
            outline: manifest.ui.outline,
          },
        ]
      : [],
  );

/**
 * The plugins in their order, each that extends another one moved right after it (sales'
 * enterprise edition after sales), so its apps, settings and widgets follow that plugin's.
 */
const afterTheirHosts = (plugins: LoadedPlugin[]) => {
  const indexOf = new Map(plugins.map((plugin, index) => [plugin.remote, index]));

  const place = (plugin: LoadedPlugin, index: number) => {
    const host =
      plugin.extends === undefined || plugin.extends === plugin.remote
        ? undefined
        : indexOf.get(plugin.extends);

    return host === undefined ? index : host + 0.5;
  };

  return plugins
    .map((plugin, index) => ({ plugin, place: place(plugin, index) }))
    .toSorted((a, b) => a.place - b.place)
    .map(({ plugin }) => plugin);
};

/** A local build of an installed plugin keeps its manifest's word on what it extends. */
const withLocalBuilds = (installed: PluginRemote[]) => {
  const local = LOCAL_REMOTES.map((remote) => {
    const known = installed.find(({ name }) => name === remote.name);

    return { ...remote, plugin: known?.plugin, extends: known?.extends };
  });

  const names = new Set(local.map(({ name }) => name));

  return [...local, ...installed.filter(({ name }) => !names.has(name))];
};

/** What a plugin extends: `core`, or the remote of the installed plugin it names. */
const hostOf = ({ extends: extended }: PluginRemote, remotes: PluginRemote[]) =>
  extended === undefined || extended === 'core'
    ? extended
    : remotes.find(({ plugin }) => plugin === extended)?.name;

/** The plugin as its code says it is, else as its manifest does; none for a broken or refused one. */
const known = (
  remote: PluginRemote,
  loaded: LoadedPlugin | null | undefined,
): Pick<LoadedPlugin, 'remote' | 'config'>[] => {
  if (loaded) return [loaded];

  if (loaded === null || !remote.outline || remote.plugin === undefined) return [];

  return [{ remote: remote.name, config: outlinedConfig(remote.plugin, remote.outline) }];
};

/**
 * Plugin UIs available to the signed-in member: the installed plugins' manifests
 * (`GET /plugins`), plus `PUBLIC_PLUGINS` for development (it wins for the same remote, so a local
 * build can stand in for a deployed one). Without the registry, the local ones still load. Plugins
 * with a publisher come last, as pages in a closed frame: none of their code is loaded.
 *
 * A plugin's code loads once per session, when a part of a page that needs it asks (`toLoad`).
 * Until then a plugin is what its manifest's outline says: its name, icon and apps. `loading`
 * while one of `toLoad`, or one whose manifest doesn't tell, isn't there yet.
 */
export const usePlugins = (toLoad: PluginsToLoad | { at: string } = NO_CODE) => {
  const registry = useQuery(
    orpc.plugins.list.queryOptions({
      staleTime: Infinity,
      retry: false,
      select: installedRemotes,
    }),
  );

  useEffect(() => {
    if (registry.error) console.error('[plugins] could not list installed plugins', registry.error);
  }, [registry.error]);

  const hosted = useQuery(
    orpc.plugins.list.queryOptions({ staleTime: Infinity, retry: false, select: hostedPlugins }),
  );

  const remotes = withLocalBuilds(registry.data ?? []);
  const needs = 'at' in toLoad ? pluginAt(remotes, toLoad.at) : toLoad;

  // Module Federation loading, not an API call: one query per remote, so each plugin's pages,
  // links and panels appear as soon as its own config arrives.
  const loaded = useQueries({
    queries: remotes.map((remote) => ({
      queryKey: ['plugin-ui', remote.name, remote.entry],
      queryFn: () => loadPlugin(remote, remotes),
      enabled: !registry.isPending && needs(remote),
      staleTime: Infinity,
      gcTime: Infinity,
      retry: false,
    })),
    combine: loadedPlugins,
  });

  return {
    plugins: [
      ...afterTheirHosts(
        remotes.flatMap((remote, index) =>
          known(remote, loaded[index]).map((plugin) => ({
            ...plugin,
            plugin: remote.plugin,
            outline: remote.outline,
            extends: hostOf(remote, remotes),
          })),
        ),
      ),
      ...(hosted.data ?? []),
    ],
    loading:
      registry.isPending ||
      remotes.some(
        (remote, index) => loaded[index] === undefined && (!remote.outline || needs(remote)),
      ),
    registry,
    remotes,
  };
};
