import { config } from '~/config';
import type { Network } from './outbound';
import { OutboundError, publicAddressOf } from './publicAddress';

/** A stream that fails once more than `maxBytes` came through. */
const capped = (maxBytes: number) => {
  let size = 0;

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.length;

      if (size > maxBytes) throw new OutboundError(`the answer is over ${maxBytes} bytes`);

      controller.enqueue(chunk);
    },
  });
};

const cutAt = async (response: Response, maxBytes: number) => {
  const chunks: Uint8Array[] = [];
  const body: AsyncIterable<Uint8Array> | Uint8Array[] = response.body ?? [];
  let size = 0;

  for await (const chunk of body) {
    chunks.push(chunk);
    size += chunk.length;

    if (size >= maxBytes) break;
  }

  return Buffer.concat(chunks).subarray(0, maxBytes);
};

const whole = async (response: Response, maxBytes: number) =>
  Buffer.from(await new Response(response.body?.pipeThrough(capped(maxBytes))).arrayBuffer());

/** Refuses a private address by name, so the caller hears why; the edge has no route to one. */
const assertPublic = async (url: URL) => {
  if (!config.outbound.allowPrivate)
    await publicAddressOf(url.hostname.replace(/^\[(.*)\]$/, '$1'));
};

const within = async <T>(timeoutMs: number, run: (signal: AbortSignal) => Promise<T>) => {
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    return await run(signal);
  } catch (error) {
    throw signal.aborted
      ? new OutboundError(`no answer within ${timeoutMs / 1000} s`, { cause: error })
      : error;
  }
};

const exchange: Network['exchange'] = async (url, request) => {
  const { method, body, headers, timeoutMs = 10_000, maxBytes = 2048, overflow = 'cut' } = request;
  const started = Date.now();

  await assertPublic(url);

  return within(timeoutMs, async (signal) => {
    // fetch doesn't tell a request never sent from one the remote may have got: count it as sent.
    request.onSent?.();

    const response = await fetch(url, {
      method,
      headers,
      signal,
      redirect: 'manual',
      ...(body.length ? { body } : {}),
    });

    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await (overflow === 'fail' ? whole : cutAt)(response, maxBytes),
      ms: Date.now() - started,
    };
  });
};

const send: Network['send'] = async (url, request, { timeoutMs, maxBytes }) => {
  await assertPublic(url);

  const answered = new AbortController();

  const late = setTimeout(
    () => answered.abort(new OutboundError(`no answer within ${timeoutMs / 1000} s`)),
    timeoutMs,
  );

  try {
    const response = await fetch(new Request(url, request), {
      redirect: 'manual',
      signal: AbortSignal.any([request.signal, answered.signal]),
    });

    return new Response(response.body?.pipeThrough(capped(maxBytes)) ?? null, response);
  } finally {
    clearTimeout(late);
  }
};

/**
 * Workers' fetch, which has no way to pin the address it connects to. It needs none: a Worker's
 * fetch reaches only the public internet (`global_fetch_strictly_public`, wrangler.jsonc).
 */
export const fetchNetwork: Network = { exchange, send };
