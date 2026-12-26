import { nextPage } from '~/lib/nextPage';

/** Someone with nowhere else to go on to: the server sends them to erxes. */
export const HOME = '/home';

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
