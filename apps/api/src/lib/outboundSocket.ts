import { lookup as dnsLookup } from 'node:dns';
import { type IncomingHttpHeaders, type IncomingMessage, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { Readable, Transform } from 'node:stream';
import { config } from '~/config';
import type { Network, OutboundAnswer } from './outbound';
import { isPrivateAddress, OutboundError } from './publicAddress';

/** Resolves like `dns.lookup`, refusing hosts with a private address (checked where it connects). */
const safeLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '');

    const [first] = addresses;

    const bad =
      !config.outbound.allowPrivate && addresses.some((entry) => isPrivateAddress(entry.address));

    if (bad || !first) {
      return callback(new OutboundError(`${hostname} resolves to a private address`), '');
    }

    return options.all ? callback(null, addresses) : callback(null, first.address, first.family);
  });
};

const BODILESS = new Set(['GET', 'HEAD']);

const exchange: Network['exchange'] = async (url, request) => {
  const { method, body, headers, timeoutMs = 10_000, maxBytes = 2048, overflow = 'cut' } = request;
  const started = Date.now();
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest;

  return new Promise<OutboundAnswer>((resolve, reject) => {
    const req = send(
      url,
      {
        method,
        // A GET or HEAD without a body sends no length; anything else says its length, 0 too.
        headers:
          body.length || !BODILESS.has(method)
            ? { ...headers, 'Content-Length': String(Buffer.byteLength(body)) }
            : headers,
        lookup: safeLookup,
        timeout: timeoutMs,
        ...(request.freshConnection && { agent: false }),
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;

        res.on('data', (chunk: Buffer) => {
          if (size < maxBytes) chunks.push(chunk);
          size += chunk.length;

          if (size > maxBytes && overflow === 'fail') {
            res.destroy(new OutboundError(`the answer is over ${maxBytes} bytes`));
          }
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).subarray(0, maxBytes),
            ms: Date.now() - started,
          }),
        );
        res.on('error', reject);
      },
    );

    req.on('timeout', () =>
      req.destroy(new OutboundError(`no answer within ${timeoutMs / 1000} s`)),
    );

    if (request.onSent) req.on('finish', request.onSent);
    req.on('error', reject);
    req.end(body);
  });
};

const NO_BODY_STATUSES = new Set([101, 204, 205, 304]);

const capped = (maxBytes: number) => {
  let size = 0;

  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;

      if (size > maxBytes) return done(new OutboundError(`the answer is over ${maxBytes} bytes`));

      return done(null, chunk);
    },
  });
};

const headersOf = (raw: IncomingHttpHeaders) => {
  const headers = new Headers();

  for (const [name, value] of Object.entries(raw)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, value);
  }

  return headers;
};

const send: Network['send'] = async (url, request, options) => {
  const body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
  const open = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const headers = Object.fromEntries(request.headers);

  return new Promise<Response>((resolve, reject) => {
    let answer: IncomingMessage | null = null;
    let piped: Transform | null = null;

    const abort = () => {
      const error = new OutboundError('the request was cancelled');

      piped?.destroy(error);
      answer?.destroy(error);
      req.destroy(error);
    };

    const detach = () => request.signal.removeEventListener('abort', abort);

    const req = open(
      url,
      {
        method: request.method,
        headers: body ? { ...headers, 'content-length': String(body.length) } : headers,
        lookup: safeLookup,
        timeout: options.timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const empty = NO_BODY_STATUSES.has(status) || request.method === 'HEAD';
        piped = empty ? null : res.pipe(capped(options.maxBytes));
        answer = res;
        res.once('end', detach);
        res.once('close', detach);
        resolve(
          new Response(piped ? Readable.toWeb(piped) : null, {
            status,
            headers: headersOf(res.headers),
          }),
        );
      },
    );

    req.once('close', () => {
      if (!answer) detach();
    });

    if (request.signal.aborted) abort();
    else request.signal.addEventListener('abort', abort, { once: true });
    req.on('timeout', () =>
      req.destroy(new OutboundError(`no answer within ${options.timeoutMs / 1000} s`)),
    );
    req.on('error', reject);
    req.end(body ?? undefined);
  });
};

/** Node's own sockets, checked on the address they connect to. */
export const socketNetwork: Network = { exchange, send };
