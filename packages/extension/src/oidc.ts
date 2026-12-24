import * as oidc from 'openid-client';
import type { PersonIdentity, RedirectSignIn } from './signIn';

interface OidcOptions {
  id: string;
  label: string;
  icon?: string;
  /** The provider's `https:` address: `https://accounts.google.com`. Its others are found there. */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /**
   * The provider's emails are its own people's, though it doesn't send `email_verified`
   * (Microsoft Entra). Never for a provider where people type any email.
   */
  trustEmail?: boolean;
  /** Emails at these domains sign in only here. */
  domains?: string[];
  /** Makes the calls to the provider: through a proxy, or to a stand-in in tests. */
  fetch?: oidc.CustomFetch;
  /** Added to the provider's sign-in address: `{ hd: 'example.com' }`. */
  parameters?: Record<string, string>;
}

const claimText = (value: unknown) => (typeof value === 'string' && value ? value : null);

/** The verifier and nonce of one sign-in, as the browser's cookie keeps them. */
const openSecret = (secret: string | null) => {
  const [verifier, nonce] = (secret ?? '').split('.');

  if (!verifier || !nonce) throw new Error('the sign-in was not started in this browser');

  return { verifier, nonce };
};

/** Sign-in through any OpenID Connect provider: Google, Microsoft Entra, Okta, Keycloak. */
export const oidcSignIn = (options: OidcOptions): RedirectSignIn => {
  const issuer = new URL(options.issuer);
  const domains = new Set((options.domains ?? []).map((domain) => domain.toLowerCase()));
  let found: Promise<oidc.Configuration> | null = null;

  // Asked once and kept; a provider that didn't answer is asked again at the next sign-in.
  const provider = () => {
    found ??= oidc
      .discovery(issuer, options.clientId, options.clientSecret, undefined, {
        [oidc.customFetch]: options.fetch,
      })
      .catch((error: unknown) => {
        found = null;

        throw error;
      });

    return found;
  };

  const personOf = (claims: oidc.IDToken): PersonIdentity => {
    const email = claimText(claims.email);

    if (!email) throw new Error(`${options.label} did not share an email address`);

    return {
      subject: claims.sub,
      email,
      emailVerified: claims.email_verified === true || options.trustEmail === true,
      fullName: claimText(claims.name),
      avatarUrl: claimText(claims.picture),
    };
  };

  return {
    kind: 'redirect',
    id: options.id,
    label: options.label,
    icon: options.icon,
    claims: domains.size
      ? (email) => domains.has(email.split('@')[1]?.toLowerCase() ?? '')
      : undefined,
    start: async ({ redirectUri, state, email }) => {
      const verifier = oidc.randomPKCECodeVerifier();
      const nonce = oidc.randomNonce();

      const url = oidc.buildAuthorizationUrl(await provider(), {
        ...options.parameters,
        redirect_uri: redirectUri,
        scope: 'openid email profile',
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        code_challenge_method: 'S256',
        state,
        nonce,
        ...(email ? { login_hint: email } : {}),
      });

      return { url: url.href, secret: `${verifier}.${nonce}` };
    },
    finish: async ({ url, redirectUri, state, secret }) => {
      const { verifier, nonce } = openSecret(secret);
      // The proxy may have changed the scheme or host: the provider compares the address we gave.
      const answer = new URL(redirectUri);

      answer.search = url.search;

      const tokens = await oidc.authorizationCodeGrant(await provider(), answer, {
        pkceCodeVerifier: verifier,
        expectedNonce: nonce,
        expectedState: state,
        idTokenExpected: true,
      });

      const claims = tokens.claims();

      if (!claims) throw new Error(`${options.label} sent no identity`);

      return personOf(claims);
    },
  };
};
