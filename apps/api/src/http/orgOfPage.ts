import { orgOfPath } from '@erxes/core-contract/workspacePaths';

/** Ids are letters, digits, `_` and `-`. */
const ORG_ID = /^[\w-]+$/;

/** Naming no workspace here is on purpose: the person asks as themselves, whichever page they are on. */
const OF_THE_PERSON = /^\/core\/v1\/(?:personal|x)\//;

interface Call {
  path: string;
  /** The page it comes from, as the browser says (`Referer`). */
  referer: string | null | undefined;
  /** The address the browser used. */
  host: string;
}

/**
 * The workspace whose page a browser's call comes from. A plugin's picture names no workspace, nor
 * do screens built before calls did. Hosts are compared without their port, which a proxy may
 * leave out.
 */
export const orgOfPage = ({ path, referer, host }: Call) => {
  const page = referer && !OF_THE_PERSON.test(path) ? URL.parse(referer) : null;

  if (!page || page.hostname !== URL.parse(`${page.protocol}//${host}`)?.hostname) return undefined;

  const org = orgOfPath(page.pathname);

  return org && ORG_ID.test(org) ? org : undefined;
};
