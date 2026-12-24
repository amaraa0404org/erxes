import type { ExtensionModule } from '@erxes/core-contract';
import type { ExtensionProps } from '@erxes/extension';
import { loadRemote, registerRemotes } from '@module-federation/enhanced/runtime';
import type { ComponentType } from 'react';

type Component = ComponentType<ExtensionProps>;

/** The builds this tab knows, by their name. */
const registered = new Map<string, string>();
const loaded = new Map<string, Promise<Component>>();

const load = async ({ manifestUrl, remote, module }: ExtensionModule): Promise<Component> => {
  if (registered.get(remote) !== manifestUrl) {
    registerRemotes(
      // A path on this server is one too: `/core/v1/x/<name>/public/…`.
      [{ name: remote, entry: new URL(manifestUrl, window.location.origin).href }],
      { force: registered.has(remote) },
    );
    registered.set(remote, manifestUrl);
  }

  const exports = await loadRemote<{ default?: Component }>(
    `${remote}/${module.replace(/^\.\//, '')}`,
  );

  const component = exports?.default;

  if (typeof component !== 'function' && typeof component !== 'object') {
    throw new Error(`${remote} has no default export in ${module}`);
  }

  return component;
};

/**
 * A component of an extension's own web build, loaded once. A failed load isn't kept, so trying
 * again fetches it again.
 */
export const loadExtensionComponent = (extension: ExtensionModule) => {
  const key = `${extension.remote}/${extension.module}`;
  const known = loaded.get(key);

  if (known) return known;

  const loading = load(extension).catch((error: unknown) => {
    loaded.delete(key);

    throw error;
  });

  loaded.set(key, loading);

  return loading;
};
