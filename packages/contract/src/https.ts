/** `Strict-Transport-Security`: for a year the browser asks this host over https only. */
export const HSTS = 'max-age=31536000';

/**
 * Sends a call that reached Cloudflare over plain http on to the same address over https; null for
 * any other. Only Cloudflare's own header says how it came: on a developer's computer all is http.
 */
export const toHttps = (request: Request) => {
  if (!request.headers.get('cf-visitor')?.includes('"http"')) return null;

  const url = new URL(request.url);

  url.protocol = 'https:';

  return Response.redirect(url.href, 301);
};
