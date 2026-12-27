import type { Installations } from './installations';
import type { oidcSignIn } from './oidc';
import type { People } from './people';
import type { Plans } from './plans';
import type { ManagedPlugins } from './plugins';
import type { SignInMethod } from './signIn';
import type { ExtensionWeb, Visitor } from './web';
import type { Workspaces } from './workspaces';

export type * from './installations';

export * from './oidc';

export type * from './people';

export * from './plans';

export type * from './plugins';

export * from './signIn';

export type * from './store';

export * from './web';

export * from './workspaces';

/** A person about to get an account: their email is proved. */
export interface NewPerson {
  email: string;
  /** The sign-in method they came through; null for an emailed code. */
  method: string | null;
}

/**
 * What code outside core adds to an erxes server. Core runs without any; each part is optional.
 * Hooks run inside requests: answer quickly, and throw only for a real fault.
 */
export interface Extension {
  /** Lowercase letters, digits and dashes: part of its addresses, `/core/v1/x/<name>`. */
  name: string;
  /** More ways to sign in, on the sign-in page in this order. */
  signIn?: SignInMethod[];
  accounts?: {
    /**
     * Whether this person may have an account. Undefined leaves it to core: anyone while
     * registration is open, and otherwise people a workspace invited.
     */
    mayCreate?: (person: NewPerson) => Promise<boolean | undefined>;
    created?: (account: { id: string; email: string; fullName: string | null }) => Promise<void>;
  };
  workspaces?: {
    created?: (workspace: { orgId: string; name: string; email: string }) => Promise<void>;
    /**
     * It is gone for good, with every row core and its plugins had of it: delete what the extension
     * keeps elsewhere. Called again a day later, and whenever it threw.
     */
    removed?: (orgId: string) => Promise<void>;
    /**
     * The id of the sign-in method this person must use to open the workspace, or null when any
     * will do. `method` is the one they used; null for a password or an emailed code.
     */
    requiredSignIn?: (visit: {
      orgId: string;
      email: string;
      method: string | null;
    }) => Promise<string | null>;
    /**
     * Its `fetch` takes messages from the owners of a workspace the server closed or deleted: they
     * get a button on the closed page and on their list of deleted workspaces. It answers
     * `GET /appeal?orgId=…` with `{ appeal: { message, at } | null }`, `at` in milliseconds, and
     * takes `POST /appeal` with `{ orgId, message }`, 5 to 1000 characters, answering the same; 429
     * when they wrote a moment ago.
     */
    contact?: boolean;
  };
  /** Which plugins each workspace has. One extension at most. */
  plans?: Plans;
  /** Answers `/core/v1/x/<name>/…` for signed-in people; the request's path starts after the name. */
  fetch?: (request: Request, visitor: Visitor) => Promise<Response>;
  /** Answers `/core/v1/x/<name>/public/…` for anyone: another service's webhooks. Check who calls. */
  publicFetch?: (request: Request) => Promise<Response>;
  /** Work on a schedule, once per occurrence for the whole deployment. */
  jobs?: { name: string; cron: string; run: () => Promise<unknown> }[];
  web?: ExtensionWeb;
}

/** A few values an extension keeps in core's database. Anything larger wants its own. */
export interface ExtensionStore {
  get: (key: string) => Promise<unknown>;
  set: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<void>;
  /** Its value, taken away in the same step: of two calls at once, one gets it. */
  take: (key: string) => Promise<unknown>;
  /** Every value whose key starts with `prefix`, by key; 1000 at most. */
  list: (prefix: string) => Promise<{ key: string; value: unknown }[]>;
}

/** What core gives an extension to build with. */
export interface ExtensionTools {
  oidcSignIn: typeof oidcSignIn;
  workspaces: Workspaces;
  people: People;
  plugins: ManagedPlugins;
  installations: Installations;
  /** The values kept under this extension's name. */
  store: (extension: string) => ExtensionStore;
  log: {
    info: (facts: Record<string, unknown>, message: string) => void;
    warn: (facts: Record<string, unknown>, message: string) => void;
  };
}

/** What a server's extension file exports as `extension`: the extension, or how to make it. */
export type ExtensionModule =
  | Extension
  | ((tools: ExtensionTools) => Extension | Promise<Extension>);
