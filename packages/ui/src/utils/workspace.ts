/*
 * The organisation a page works in, when erxes serves it under `/o/<orgId>/` (web's router base;
 * core's typed client reads the same prefix for its `X-Erxes-Org` header). It is read once, when
 * erxes-ui loads, since stored atoms read their keys as they are made. Switching organisation
 * loads a new page, so it never changes under a tab. erxes-ui is a Module Federation singleton,
 * so plugin UIs share it.
 */

const ORG_PATH = /^\/o\/([^/?#]+)(?:[/?#]|$)/;

/** The query parameter that names the organisation where a header can't (core's `erxesOrg`). */
const ORG_QUERY = 'erxesOrg';

const orgOfPage = () => {
  const match = ORG_PATH.exec(globalThis.location?.pathname ?? '')?.[1];

  if (!match) return null;

  try {
    return decodeURIComponent(match);
  } catch {
    return null;
  }
};

const orgId = orgOfPage();

/** The router's base for this page: `/o/<orgId>`, or '' when unscoped. */
export const workspaceBasePath = () => (orgId ? `/o/${encodeURIComponent(orgId)}` : '');

/**
 * A core address the browser opens itself, for the page's organisation. On a scoped page
 * `/core/v1/files/…` gets `erxesOrg`; other addresses pass as they are.
 */
export const scopeCoreAddress = (address: string) => {
  if (!orgId || !address.startsWith('/core/')) return address;

  const url = new URL(address, 'http://page');

  if (url.searchParams.has(ORG_QUERY)) return address;

  url.searchParams.set(ORG_QUERY, orgId);

  return `${url.pathname}${url.search}${url.hash}`;
};

/** Keys every organisation shares: display preferences that follow the person. */
const ACCOUNT_KEY = /^erxes:(ui|account):/;

/**
 * A browser storage key for this page: `erxes:<area>:<name>` becomes
 * `erxes:o:<orgId>:<area>:<name>`, so drafts, tabs and assistant state stay with their
 * organisation and two tabs in two organisations never share them. `erxes:ui:` and
 * `erxes:account:` keys stay shared.
 */
export const workspaceStorageKey = (key: string) => {
  if (!orgId || ACCOUNT_KEY.test(key) || !key.startsWith('erxes:')) return key;

  return `erxes:o:${orgId}:${key.slice('erxes:'.length)}`;
};
