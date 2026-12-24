import type { IncomingHttpHeaders } from 'node:http';
import { isIP } from 'node:net';
import { openScope } from '@erxes/core-db';
import { config } from '~/config';
import { fetchNetwork } from './outboundFetch';
import { socketNetwork } from './outboundSocket';
import { onWorkers } from './platform';
import { isPrivateAddress, OutboundError, publicAddressOf } from './publicAddress';

/**
 * Requests to addresses members type in (webhooks, automation calls). Outside
 * development they must be https and may only reach public unicast addresses,
 * checked on the address actually connected to, so DNS can't be used to slip
 * past (SSRF).
 */

/** Checks a URL members give before saving it. */
export const assertOutboundUrl = (raw: string) => {
  const url = new URL(raw);

  if (url.protocol !== 'https:' && !(config.outbound.allowPrivate && url.protocol === 'http:')) {
    throw new OutboundError('Use an https address');
  }

  if (url.username || url.password) throw new OutboundError("Don't put credentials in the address");

  // An IPv6 literal keeps its brackets in `hostname`, and Node connects to a literal without a lookup.
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');

  if (!config.outbound.allowPrivate && isIP(host) && isPrivateAddress(host)) {
    throw new OutboundError('Private and local addresses are not allowed');
  }

  return url;
};

export interface OutboundResponse {
  status: number;
  /** The first 2 KB of the body, or all of it up to the `maxBytes` asked for. */
  body: string;
  ms: number;
}

export interface OutboundRequest {
  method: string;
  /** Empty for none. */
  body: Buffer | string;
  headers: Record<string, string>;
  timeoutMs?: number;
  /** The body read at most; the rest is dropped. */
  maxBytes?: number;
  /** `fail` rejects an answer longer than `maxBytes` instead of cutting it. */
  overflow?: 'cut' | 'fail';
  /**
   * Called once the whole request is handed to the network: from then on a failure may come
   * after the remote got it. A refused connection or an unknown host fails before this.
   */
  onSent?: () => void;
  /**
   * Opens a connection of its own instead of reusing a kept-alive one, which the remote may have
   * closed meanwhile: a reset after `onSent` then means the remote dropped this request.
   */
  freshConnection?: boolean;
}

export interface OutboundAnswer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
  ms: number;
}

/** How requests leave: refuses a private address where it connects, and caps what comes back. */
export interface Network {
  /** Sends one request and reads its answer. */
  exchange: (url: URL, request: OutboundRequest) => Promise<OutboundAnswer>;
  /** Sends one `Request`, its redirects unfollowed; the body streams. */
  send: (url: URL, request: Request, options: Required<FetchOutboundOptions>) => Promise<Response>;
}

const network = onWorkers ? fetchNetwork : socketNetwork;

/**
 * Sends one request; resolves with any HTTP answer, its body cut at `maxBytes`, rejects on
 * network errors and timeouts. Never inside a tenant scope: a slow remote would hold its
 * transaction and row locks open. Read in a short scope, call out after it.
 */
export const requestOutbound = async (raw: string, request: OutboundRequest) => {
  if (openScope()) {
    throw new Error(
      'An outbound call was made inside a database transaction; call out after it ends',
    );
  }

  return network.exchange(assertOutboundUrl(raw), request);
};

/**
 * POSTs `body` and reads the first 2 KB of the answer, as `requestOutbound`; with `maxBytes`,
 * the whole answer up to that size, and an answer over it rejects.
 */
export const postOutbound = async (
  raw: string,
  body: string,
  headers: Record<string, string>,
  { timeoutMs = 10_000, maxBytes }: { timeoutMs?: number; maxBytes?: number } = {},
): Promise<OutboundResponse> => {
  const answer = await requestOutbound(raw, {
    method: 'POST',
    body,
    headers,
    timeoutMs,
    ...(maxBytes ? { maxBytes, overflow: 'fail' as const } : {}),
  });

  return {
    status: answer.status,
    body: answer.body.toString('utf8').slice(0, maxBytes ? undefined : 2048),
    ms: answer.ms,
  };
};

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

const MAX_REDIRECTS = 5;

export interface FetchOutboundOptions {
  timeoutMs?: number;
  maxBytes?: number;
}

const followed = async (
  raw: string,
  request: Request,
  options: Required<FetchOutboundOptions>,
  left: number,
): Promise<Response> => {
  const url = assertOutboundUrl(raw);
  const response = await network.send(url, request, options);
  const location = response.headers.get('location');

  if (!REDIRECTS.has(response.status) || !location || request.redirect === 'manual') {
    return response;
  }

  if (left <= 0) throw new OutboundError('too many redirects');

  await response.body?.cancel();

  const next = new URL(location, url).toString();
  const asGet = response.status === 303 || request.method === 'POST';

  return followed(
    next,
    asGet ? new Request(next, { method: 'GET', headers: request.headers }) : request,
    options,
    left - 1,
  );
};

export const fetchOutbound =
  ({ timeoutMs = 30_000, maxBytes = 5_000_000 }: FetchOutboundOptions = {}) =>
  async (input: string | URL, init?: RequestInit): Promise<Response> => {
    if (openScope()) {
      throw new Error(
        'An outbound call was made inside a database transaction; call out after it ends',
      );
    }

    const raw = String(input);

    return followed(raw, new Request(raw, init), { timeoutMs, maxBytes }, MAX_REDIRECTS);
  };

export const linkUrl = (raw: string, base?: string) => {
  const url = URL.parse(raw.trim(), base);

  if (!url || url.href.length > 2000 || url.username || url.password) return null;

  const http = url.protocol === 'http:' && config.outbound.allowPrivate;

  return url.protocol === 'https:' || http ? url : null;
};

export const publicLinkUrl = async (raw: string, base?: string): Promise<URL | null> => {
  const url = linkUrl(raw, base);

  if (!url || config.outbound.allowPrivate) return url;

  try {
    assertOutboundUrl(url.href);
    await publicAddressOf(url.hostname.replace(/^\[(.*)\]$/, '$1'));

    return url;
  } catch {
    return null;
  }
};
