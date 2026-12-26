import type { Plugin } from '@erxes/core-contract';
import { namedIcon } from './namedIcon';
import { NOTHING_ELSE } from './outlinedPlugin';
import type { LoadedPlugin } from './types';

/**
 * An installed plugin whose screens run in a closed frame, as the app menu, Home and the routes
 * know plugins. Read from its manifest alone: nothing of the plugin's loads into erxes.
 */
export const hostedPlugin = ({ name, manifest, installation, publisher }: Plugin) => {
  const frame = manifest?.frame;
  const [first] = frame?.pages ?? [];

  if (!publisher || !frame || !first || installation?.status !== 'active') return [];

  const plugin: LoadedPlugin = {
    // No remote's name has a colon, so it is never mistaken for one.
    remote: `frame:${name}`,
    plugin: name,
    title: manifest.title,
    config: { name, path: name, icon: namedIcon(first.icon), ...NOTHING_ELSE },
    frame,
  };

  return [plugin];
};
