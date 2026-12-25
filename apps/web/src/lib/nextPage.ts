import { createLoader, createParser } from 'nuqs';
import { paths } from './paths';

/** Stands for this site: an address that resolves off it names another one. */
const HERE = 'http://here.invalid';

/**
 * `address` when it is a page of this site, as the path to it; null for any other site, however
 * it is spelled (`//elsewhere`, `/\elsewhere`).
 */
export const ownPage = (address: string) => {
  const url = address.startsWith('/') ? URL.parse(address, HERE) : null;

  return url?.origin === HERE ? `${url.pathname}${url.search}${url.hash}` : null;
};

/** `?next=`: the page of this site to go on to. Another site's address reads as none. */
export const nextPageQuery = {
  next: createParser({ parse: ownPage, serialize: (page: string) => page }),
};

const load = createLoader(nextPageQuery);

/** The page `?next=` asks to go on to, outside React. */
export const nextPage = () => load(window.location.search).next;

/** The page to sign in on, on the way to `page`. */
export const signInAddress = (page: string) =>
  page === paths.home ? paths.signIn : `${paths.signIn}?next=${encodeURIComponent(page)}`;
