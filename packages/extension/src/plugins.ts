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
  /**
   * Its newest version, which the workspaces in `audience` run. Checked like any manifest, and
   * refused when it has more than such a plugin may.
   */
  manifest: unknown;
  /** Who sees it before anybody else may; at most 1,000. */
  audience: PluginReader[];
  /**
   * Versions that only these workspaces run, such as one somebody looks at before it is released.
   * They count in `audience`'s 1,000, and this version is theirs when they are in both.
   */
  trials?: { manifest: unknown; audience: PluginReader[] }[];
  /**
   * The version every other workspace gets, and who may install it: `all`, `link` (in no list,
   * found by its name) or `listed` (nobody new; it stays where it is). Without one, only
   * `audience` has the plugin.
   */
  released?: { manifest: unknown; audience: 'all' | 'link' | 'listed' } | null;
  /** Off everywhere, still installed: it keeps its place, and its frame says that it is stopped. */
  disabled: boolean;
}

/** Plugins kept by an extension, not by the server's `CORE_PLUGIN_KEYS`. */
export interface ManagedPlugins {
  /**
   * Makes it, or replaces it whole. A workspace that left the audience gets the released version,
   * or loses the plugin at once when there is none. A new version reaches the workspaces in
   * `audience` at once, without the scopes and sites their owner hasn't said yes to. In any other,
   * one that asks for more waits for that yes, and the version it has keeps running.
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
  /** How many workspaces run each of its versions. */
  versionsIn: (
    publisher: string,
    name: string,
  ) => Promise<{ version: string; workspaces: number }[]>;
}
