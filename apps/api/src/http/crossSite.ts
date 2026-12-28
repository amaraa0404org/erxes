import type { Request } from 'express';

/** Whether a browser sent it from another site's page. */
export const isCrossSite = (req: Request) => {
  const site = req.headers['sec-fetch-site'];

  if (site) {
    return site !== 'same-origin' && site !== 'none';
  }

  const origin = req.headers.origin;

  // Chrome says no site with a WebSocket, whose scheme some proxies pass on as ws or wss.
  const scheme = req.protocol.replace(/^ws/, 'http');

  // The host the browser used: behind web's Worker, only X-Forwarded-Host says it.
  return Boolean(origin) && origin !== `${scheme}://${req.host}`;
};

/**
 * A cookie-signed change must come from erxes' own pages: browsers send the
 * cookie on cross-site requests too. Bearer-token calls are not affected.
 */
export const isCrossSiteWrite = (req: Request) =>
  !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && isCrossSite(req);
