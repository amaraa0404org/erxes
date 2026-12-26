import { nextPage } from '~/lib/nextPage';

/** Someone with nowhere else to go on to: the server sends them to erxes. */
export const HOME = '/home';

/** Password & security, the one page here for somebody who is signed in. */
export const SECURITY = '/security';

/** Where somebody signed in confirms it is them, for a site that asks. */
export const CONFIRM = '/confirm';

const REQUEST = '/authorize';

/** `?next=` as the request of the site the person came from; null when they came by themselves. */
const requestOf = (next: string | null) => {
  const url = new URL(next ?? HOME, window.location.origin);

  return url.pathname === REQUEST ? url : null;
};

/** What the site they came from said of them (`auth.signInRequest`). */
export const hintOf = (next: string | null) => requestOf(next)?.searchParams.get('hint') ?? null;

/** The same request with `added` in it. */
export const requestWith = (next: string | null, added: Record<string, string>) => {
  const url = requestOf(next);

  if (!url) return next;

  Object.entries(added).forEach(([name, value]) => url.searchParams.set(name, value));

  return `${url.pathname}${url.search}`;
};

/** They pressed Join: the site they go back to accepts the invitation with this. */
export const joinAddress = () => requestWith(nextPage(), { joined: '1' }) ?? HOME;

/** Back to the page `to` they came from, or to erxes. The server knows which sites those can be. */
export const wayBack = (to: string | null) =>
  to === null ? HOME : `${HOME}?to=${encodeURIComponent(to)}`;

/** To `page` here once somebody is signed in: as in erxes, or by signing in. */
export const enterAddress = (page: string) => `/enter?next=${encodeURIComponent(page)}`;
