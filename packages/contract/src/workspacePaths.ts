/** The header that names the organisation a call is for, on a page under `/o/<orgId>/`. */
export const ORG_HEADER = 'X-Erxes-Org';

/** The same as a query parameter, for requests that can't carry a header: streams, file links. */
export const ORG_QUERY = 'erxesOrg';

/** On a call from a page the person is in, not one from a tab they left open. */
export const FRONT_HEADER = 'X-Erxes-Front';

const ORG_PATH = /^\/o\/([^/?#]+)(?:[/?#]|$)/;

/** The organisation a page address is under (`/o/<orgId>/…`), or null for an unscoped one. */
export const orgOfPath = (pathname: string) => {
  const match = ORG_PATH.exec(pathname)?.[1];

  if (!match) return null;

  try {
    return decodeURIComponent(match);
  } catch {
    return null;
  }
};

/** The app's base for an organisation's pages: `/o/<orgId>`, where one address serves several. */
export const orgBasePath = (orgId: string) => `/o/${encodeURIComponent(orgId)}`;

/** The one page to sign in, sign up and get past a forgotten password; `?next=` is where to. */
export const SIGN_IN_PATH = '/sign-in';

/** Where people sign in at the server's own address (`setupStatus.signInPage`); core knows it. */
export const SIGN_IN_START = '/core/v1/sign-in/erxes';

/** Where a person's Password & security page is then, with `back` to where they came from. */
export const SECURITY_START = '/core/v1/sign-in/security';

/** Stands for this site: an address that resolves off it names another one. */
const HERE = 'http://here.invalid';

/**
 * `address` when it is a page of this site, as the path to it; null for any other site, however
 * it is spelled (`//elsewhere`, `/\elsewhere`).
 */
export const ownPage = (address: string) => {
  const url = address.startsWith('/') ? URL.parse(address, HERE) : null;

  return url?.origin === HERE && !url.pathname.startsWith('//')
    ? `${url.pathname}${url.search}${url.hash}`
    : null;
};

/** The language someone reads at a sign-in server of its own, on its way back to erxes. */
export const LANGUAGE_COOKIE = 'erxes_lang';
