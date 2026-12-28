import { orgBasePath, ownPage, SIGN_IN_PATH } from '@erxes/core-contract/workspacePaths';
import type { Request } from 'express';

/** Asked for by programs, at an old address as at today's. */
const CALLS = ['/core/', '/gateway/', '/.well-known/', '/health', '/ready'];

/** Where an app sends a person to allow it: the one page of core's own. */
const AUTHORIZE = '/core/v1/oauth/authorize';

/** The ways into a workspace old erxes had, with a token only it knows: to the workspace now. */
const OLD_WAYS_IN = new Set(['/gateway/pl:core/core-login', '/core/v1/auth/switch']);

/** Whether a person opens a page with this call; a program's is answered where it comes. */
export const opensPage = ({ method, path }: Request) =>
  ['GET', 'HEAD'].includes(method) &&
  (path === AUTHORIZE || OLD_WAYS_IN.has(path) || !CALLS.some((start) => path.startsWith(start)));

/** What the browser does with the answer: shows it as its page, or in a frame; else a part of one. */
export const shownAs = (req: Request) => {
  // Not sent over http, by older browsers or by programs.
  const dest = req.get('sec-fetch-dest');

  if (!dest) return req.get('accept')?.includes('text/html') ? 'page' : 'link';

  return dest === 'document' ? 'page' : dest === 'iframe' ? 'link' : 'part';
};

const pathOf = ({ pathname, search }: URL) => `${pathname}${search}`;

/** Today's address of the page an old one asks for; `at` is the workspace's old address. */
export const pageNow = (asked: string, { orgId, at }: { orgId: string; at: string }): string => {
  const page = new URL(ownPage(asked) ?? '/', at);

  if (page.pathname === AUTHORIZE) {
    // The app goes on with the address it knows (`oauthBaseOf`).
    page.searchParams.set('erxesOrg', orgId);
    page.searchParams.set('erxesAt', at);

    return pathOf(page);
  }

  // Each workspace's page asks who it is by itself: its sign-in leads to the page it was for.
  if (page.pathname === SIGN_IN_PATH)
    return page.searchParams.has('next')
      ? pageNow(page.searchParams.get('next') ?? '/', { orgId, at })
      : `${orgBasePath(orgId)}/`;

  if (page.pathname.startsWith('/o/')) return pathOf(page);

  return OLD_WAYS_IN.has(page.pathname) || page.pathname.startsWith('/core/')
    ? `${orgBasePath(orgId)}/`
    : `${orgBasePath(orgId)}${pathOf(page)}`;
};
