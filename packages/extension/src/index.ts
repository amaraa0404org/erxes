import type { oidcSignIn } from './oidc';
import type { SignInMethod } from './signIn';

export * from './oidc';

export * from './signIn';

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
     * The id of the sign-in method this person must use to open the workspace, or null when any
     * will do. `method` is the one they used; null for a password or an emailed code.
     */
    requiredSignIn?: (visit: {
      orgId: string;
      email: string;
      method: string | null;
    }) => Promise<string | null>;
  };
}

/** What core gives an extension to build with. */
export interface ExtensionTools {
  oidcSignIn: typeof oidcSignIn;
}

/** What a server's extension file exports as `extension`: the extension, or how to make it. */
export type ExtensionModule =
  | Extension
  | ((tools: ExtensionTools) => Extension | Promise<Extension>);
