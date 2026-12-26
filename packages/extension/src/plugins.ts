/** Someone who may see and install a plugin, and the workspace they may do it in. */
export interface PluginReader {
  orgId: string;
  accountId: string;
}

/** A plugin an extension keeps: its people never write to core themselves. */
export interface ManagedPlugin {
  name: string;
  /** Whose it is: only the same publisher replaces or removes it. */
  publisher: string;
  /** SHA-256 of its client secret, in hex. */
  secretHash: string;
  /** Checked like any manifest, and refused when it has more than such a plugin may. */
  manifest: unknown;
  audience: PluginReader[];
  /** Off everywhere, still installed: it keeps its place, and its frame says that it is stopped. */
  disabled: boolean;
}

/** Plugins kept by an extension, not by the server's `CORE_PLUGIN_KEYS`. */
export interface ManagedPlugins {
  /**
   * Makes it, or replaces it whole. A workspace that left the audience loses it at once. New
   * scopes wait for whoever installed it.
   */
  put: (plugin: ManagedPlugin) => Promise<void>;
  /** Removes it from every workspace; false when the publisher has none by that name. */
  remove: (publisher: string, name: string) => Promise<boolean>;
  /** Who may see it now. */
  audience: (publisher: string, name: string) => Promise<PluginReader[]>;
  /** Takes it from these workspaces, leaving the rest as it is. */
  withdraw: (publisher: string, name: string, orgIds: string[]) => Promise<void>;
  /** The workspaces it is installed and running in. */
  installedIn: (publisher: string, name: string) => Promise<string[]>;
}
