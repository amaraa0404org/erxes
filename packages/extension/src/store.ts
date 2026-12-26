import type { ComponentType, ReactNode } from 'react';
import type { PluginPrice } from './plans';

/** A plugin of this server, with its words in the reader's language. */
export interface StorePlugin {
  /** `sales`. */
  name: string;
  title: string;
  description: string;
  version: string | null;
  icon: ComponentType<{ className?: string }>;
  /** Made for these countries (ISO 3166); none: everywhere. */
  countries: string[];
  installed: boolean;
  /** Its newer version asks for more scopes or sites than were approved. */
  needsApproval: boolean;
  /** Why it is off, or that it is stopped everywhere. */
  problem: string | null;
  /** Its first page, once it is installed and has one. */
  opens: string | null;
  /** Kept by an extension: no plan sells it. */
  isPrivate: boolean;
  /**
   * In no list: it is here because the address names it (`?plugin=`) or it is installed. Show it
   * by itself, never among others where it isn't installed.
   */
  isByLink: boolean;
  /** Sites its server sends data to. */
  sites: string[];
  /** Of `sites`, those its newer version adds, which nobody approved yet. */
  newSites: string[];
  /** What it may do here. New: nobody approved it yet. */
  access: { scope: string; label: string; isNew: boolean }[];
  /** Its line in the workspace's plan; null where it has none. */
  plan: {
    status: 'active' | 'past_due' | 'canceling' | null;
    access: 'full' | 'warning' | 'read_only' | 'off';
    readOnlyUntil: string | null;
  } | null;
  /** What it costs a month at least, where it is sold. */
  price: PluginPrice | null;
}

/** What core gives the page of `web.store` to show, and what it may do there. */
export interface Store {
  plugins: StorePlugin[];
  /** The workspace has the plugins in its plan, not every one. */
  plans: boolean;
  /** This person may install and remove plugins. */
  manages: boolean;
  /** The workspace's country (ISO 3166). */
  country: string | null;
  /** An extension sells plugins: `show('plugin', name)` draws its offer. */
  sells: boolean;
  /** An install or removal is running. */
  changing: boolean;
  /** Installs the plugin, or approves what its new version asks for. */
  install: (plugin: string) => void;
  /** Removes the plugin once the person confirms. */
  uninstall: (plugin: string) => void;
  /** What extensions add above the plugins, or in one plugin's own sheet. */
  show: (slot: 'marketplace' | 'plugin', plugin?: string) => ReactNode;
}
