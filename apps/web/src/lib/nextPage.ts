import { ownPage } from '@erxes/core-contract/workspacePaths';
import { createLoader, createParser } from 'nuqs';
import { paths } from './paths';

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
