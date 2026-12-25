/** The header that names the organisation a call is for, on a page under `/o/<orgId>/`. */
export const ORG_HEADER = 'X-Erxes-Org';

/** The same as a query parameter, for requests that can't carry a header: streams, file links. */
export const ORG_QUERY = 'erxesOrg';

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
