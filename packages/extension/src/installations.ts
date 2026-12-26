/** How many workspaces have a plugin. */
export interface PluginUse {
  plugin: string;
  /** Workspaces that ever installed it, those that removed it since included. */
  installs: number;
  /** Workspaces it is running in now. */
  active: number;
}

/** A plugin in one workspace. */
export interface Installation {
  /** Installing it again after a removal starts anew. */
  installedAt: string;
  /** When it was removed or turned off; null while it runs. */
  removedAt: string | null;
}

/** Where the server's plugins are installed, for an extension that lists or reviews them. */
export interface Installations {
  /**
   * Every plugin somebody installed. It names no workspace, and leaves out deleted ones and those a
   * plugin is listed for (`plugins.put`'s `audience`): its own people's.
   */
  counts: () => Promise<PluginUse[]>;
  /** Null when the workspace never had it. */
  find: (orgId: string, plugin: string) => Promise<Installation | null>;
}
