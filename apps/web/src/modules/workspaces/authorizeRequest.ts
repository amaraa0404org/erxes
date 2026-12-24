const AUTHORIZE = '/core/v1/oauth/authorize?';

/** Whether `next` is an app's "Sign in with erxes" request, which core answers. */
export const isAuthorizeRequest = (next: string | null): next is string =>
  next?.startsWith(AUTHORIZE) ?? false;

/** The same request, answered as the person's member in workspace `orgId`. */
export const authorizeIn = (next: string, orgId: string) => {
  const url = new URL(next, window.location.origin);

  url.searchParams.set('erxesOrg', orgId);

  return `${url.pathname}${url.search}`;
};
