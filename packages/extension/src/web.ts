import type { Store } from './store';

/** Who opened an extension's page or called its address: a signed-in person, checked by core. */
export interface Visitor {
  /** Their account, which stays when the email changes; null for a member without one. */
  accountId: string | null;
  /**
   * An email that is theirs for sure: where people have accounts, their account's once they proved
   * the mailbox. Empty when nobody proved one, so it can say who someone is.
   */
  email: string;
  fullName: string | null;
  /** The workspace they are in; null on the server's own pages. */
  workspace: {
    orgId: string;
    name: string;
    /** The email the workspace has for them. Any admin there may have typed it: only write to it. */
    memberEmail: string | null;
    /** Their member id there. */
    userId: string;
    owner: boolean;
    /** They may install and remove plugins. */
    managesPlugins: boolean;
    /** erxes support on a visit, never an owner. */
    support: boolean;
    /** Members who sign in. */
    seats: number;
  } | null;
}

interface Text {
  en: string;
  mn: string;
}

/** A page of the extension's own. */
export interface ExtensionPage {
  /** The last part of its address: lowercase letters, digits and dashes. */
  path: string;
  title: Text;
  /** Exposed by the extension's web build: `./Console`. */
  module: string;
  /** Whether this person sees it. The page's own calls must check again. */
  visible: (visitor: Visitor) => boolean | Promise<boolean>;
}

/**
 * What the extension shows in erxes: React components in a Module Federation build it hosts
 * itself, each given `ExtensionProps`. The released erxes image stays as it is.
 */
export interface ExtensionWeb {
  /**
   * Its build's `mf-manifest.json`: an address the browser reaches, or a path on this server, such
   * as the extension's own `/core/v1/x/<name>/public/…`.
   */
  manifestUrl: string;
  /** The build's Module Federation name: `billing_ui`. */
  remote: string;
  /** The Marketplace page itself, in place of core's plain list of plugins. It gets `store`. */
  store?: string;
  /** Above the plugins of that page: what the workspace has, and what it could. */
  marketplace?: string;
  /** In a plugin's own sheet there: what it costs, and buying it. */
  plugin?: string;
  /** Settings › Billing: invoices, payment method, seats. */
  billing?: string;
  /**
   * What the workspace has left to use and buying more: one component, drawn in the top bar, beside
   * the assistant and in the AI settings. `placement` says where, so it fits.
   */
  credits?: string;
  /** Pages about the whole server, opened from the person's Profile. */
  pages?: ExtensionPage[];
}

/** What core gives each of an extension's components. */
export interface ExtensionProps {
  /** `fetch` to this extension's own addresses, signed in: `fetch('/invoices')`. */
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  workspace: { orgId: string; name: string } | null;
  language: string;
  /** The workspace's plan changed: core shows it now. */
  planChanged: () => void;
  /** The plugin whose sheet it is in, on the Marketplace. */
  plugin?: string | null;
  /** The plugins and what may be done with them, for the page of `web.store`. */
  store?: Store;
  /** Where on the page it is. */
  placement?: 'topbar' | 'rail' | 'assistant' | 'out-of-credits' | 'settings-ai' | 'billing';
  /** Opens a page of the workspace it is in, without loading erxes again: `/settings/billing`. */
  onNavigate?: (path: string) => void;
}
