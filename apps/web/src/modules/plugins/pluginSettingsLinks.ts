import { pluginSettingsPath } from './pluginDataFields';
import { pluginName, usePluginText } from './pluginText';
import { usePlugins } from './usePlugins';

/** One link per plugin the member may use that has settings. */
export const usePluginSettingsLinks = (toLoad?: Parameters<typeof usePlugins>[0]) => {
  const { plugins } = usePlugins(toLoad);
  const text = usePluginText();

  return plugins.flatMap(({ remote, config }) => {
    const to = pluginSettingsPath(config);

    return to ? [{ remote, to, name: pluginName(text, config.name), icon: config.icon }] : [];
  });
};
