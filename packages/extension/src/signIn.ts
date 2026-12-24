/** Who a person is at another service. */
export interface PersonIdentity {
  /** Their id there. It must never change or be given to someone else: an email is not one. */
  subject: string;
  email: string;
  /** The service checked that they read this mailbox. Core refuses to match people by any other. */
  emailVerified: boolean;
  fullName?: string | null;
  avatarUrl?: string | null;
}

interface Method {
  /** Kept with the account of whoever signs in with it, so it never changes: `google`. */
  id: string;
  /** What the button says after "Continue with": `Google`. */
  label: string;
  /** An image address for the button. */
  icon?: string;
  /**
   * Whether this email signs in only here: a company that manages its people's sign-in. Core then
   * sends them here instead of asking for a password or a code.
   */
  claims?: (email: string) => boolean | Promise<boolean>;
  /** False: the sign-in page has no button for it, and only the emails it `claims` go there. */
  button?: boolean;
}

export interface SignInStart {
  /** Where the service sends the browser back, in every step the same. */
  redirectUri: string;
  /** Goes to the service and comes back unchanged; core checks it. In SAML it is `RelayState`. */
  state: string;
  /** The email the person typed, when they did. */
  email: string | null;
}

/** Signs in on the service's own page: OAuth, OpenID Connect or SAML. */
export interface RedirectSignIn extends Method {
  kind: 'redirect';
  /** The service's page. `secret` stays in this browser's cookie until `finish` gets it back. */
  start: (request: SignInStart) => Promise<{ url: string; secret?: string }>;
  /** Who came back, from the address they came back to. Throws when the service refused them. */
  finish: (answer: {
    url: URL;
    /** What the service posted, when it answers with a form as SAML does: `SAMLResponse`. */
    form: URLSearchParams | null;
    redirectUri: string;
    state: string;
    secret: string | null;
  }) => Promise<PersonIdentity>;
}

/** Signs in with a login and password typed on erxes' page: a directory, an older system. */
export interface PasswordSignIn extends Method {
  kind: 'password';
  /** What the login field asks for: `Employee number`. Email by default. */
  loginLabel?: string;
  /** Who they are, or null when the login or password is wrong. */
  check: (attempt: { login: string; password: string }) => Promise<PersonIdentity | null>;
}

export type SignInMethod = RedirectSignIn | PasswordSignIn;
