import {
  CORE_API_PREFIX,
  LIVE_PING,
  LIVE_PONG,
  LIVE_REOPEN,
  LiveMode,
  StreamChanged,
  StreamMessage,
  StreamTyping,
} from '@erxes/core-contract';
import { scopeCoreAddress } from '@erxes/core-contract/client';
import { jsonOf } from 'erxes-ui';
import { z } from 'zod';

/**
 * Live updates from core's streams, WebSockets: the organisation's
 * (`GET /core/v1/stream`) and the signed-in person's (`GET /core/v1/personal/stream`).
 *
 * One stream per browser, not per tab: tabs elect a leader with Web Locks;
 * the leader holds the WebSocket and relays every message to the other tabs
 * over a BroadcastChannel. When the leader tab closes, its lock is released and
 * another tab takes over.
 *
 * Messages are signals, not data: `changed { topics }` and `resync`. Queries
 * refetch through the normal API. A stream opened anew says until when the
 * browser heard everything, and core tells what changed since. While the stream
 * can't push (`mode: polling`, offline) queries fall back to polling.
 */

/** What the tab holding the stream tells the others: still connecting, or the stream's mode. */
const liveMode = z.union([z.literal('connecting'), LiveMode]);

const liveMessage = z.discriminatedUnion('event', [
  z.object({ event: z.literal('changed'), data: StreamChanged }),
  z.object({ event: z.literal('typing'), data: StreamTyping }),
  z.object({ event: z.literal('resync') }),
]);

/** What tabs say to each other: stream messages, the leader's mode, and a follower asking for it. */
const wire = z.union([
  liveMessage,
  z.object({ event: z.literal('mode'), data: liveMode }),
  z.object({ event: z.literal('mode?') }),
]);

export type LiveMode = z.infer<typeof liveMode>;

export type LiveMessage = z.infer<typeof liveMessage>;

type Wire = z.infer<typeof wire>;

/** Keeps proxies from closing a quiet stream, and shows when it broke. */
const PING_MS = 25_000;

/** How long a ping's answer may take, or a new stream's hello. */
const ANSWER_MS = 10_000;

/** Browsers whose streams end together come back over this long. */
const SPREAD_MS = 3000;

/** How long a stream may take to come, or to come back, before queries poll. */
const REOPEN_MS = 10_000;

/** A message of core's, or null (logged) when it isn't the expected shape. */
const readMessage = (data: unknown) => {
  const parsed = jsonOf(StreamMessage).safeParse(data);

  if (parsed.success) return parsed.data;

  console.warn('Ignored a malformed live message', parsed.error.issues);

  return null;
};

/** A stream and the name its tabs share it under. */
export interface StreamSource {
  name: string;
  url: string;
}

/** An organisation's stream: a tab under `/o/<orgId>/` never hears another organisation's signals. */
export const workspaceStream = (orgId: string | null): StreamSource => ({
  name: orgId ? `:${orgId}` : '',
  url: scopeCoreAddress(`${CORE_API_PREFIX}/stream`, orgId),
});

/** The signed-in person's own stream, the same one for tabs in every organisation. */
export const PERSON_STREAM: StreamSource = {
  name: '@person',
  url: `${CORE_API_PREFIX}/personal/stream`,
};

/** One stream per browser for each `StreamSource`: the tabs that listen to it share it. */
export class LiveClient {
  private readonly channelName: string;
  private readonly lockName: string;
  private readonly streamUrl: string;

  constructor({ name, url }: StreamSource) {
    this.channelName = `erxes-live${name}`;
    this.lockName = `erxes-live-leader${name}`;
    this.streamUrl = url;
  }

  private mode: LiveMode = 'connecting';
  private readonly modeListeners = new Set<() => void>();
  private readonly listeners = new Set<(message: LiveMessage) => void>();
  private channel: BroadcastChannel | null = null;
  private socket: WebSocket | null = null;
  /** Ends what the open stream runs beside it. */
  private release: (() => void) | null = null;
  /**
   * Until when this browser knows everything, by core's clock: never later than what core had told
   * by then, as a message may wait while the page sleeps. `run` names the server that told it; null
   * for a time any server can go on from.
   */
  private known: { until: number; run: string | null } | null = null;
  private releaseLock: (() => void) | null = null;
  private lockRequest: AbortController | null = null;
  private users = 0;
  private leading = false;
  /** This tab has fetched once since it listens. */
  private synced = false;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Has queries poll when no stream is back in time. */
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  getMode = () => this.mode;

  /** Back online (laptop woke, Wi-Fi back): reconnect now, not after the backoff. */
  private onOnline = () => {
    if (!this.leading || this.socket) return;

    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retries = 0;
    this.open();
  };

  /** Another tab spoke. */
  private onChannelMessage = ({ data }: MessageEvent<unknown>) => {
    const parsed = wire.safeParse(data);

    if (!parsed.success) return;

    const message = parsed.data;

    if (message.event === 'mode') {
      // The stream was open before this tab listened: whatever happened meanwhile is fetched now.
      if (!this.synced && message.data === 'live') this.deliver({ event: 'resync' }, false);

      this.setMode(message.data, false);
    } else if (message.event === 'mode?') {
      if (this.socket) this.post({ event: 'mode', data: this.mode });
    } else this.deliver(message, false);
  };

  subscribeMode = (listener: () => void) => {
    this.modeListeners.add(listener);

    return () => this.modeListeners.delete(listener);
  };

  subscribe(listener: (message: LiveMessage) => void) {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  private post(message: Wire) {
    this.channel?.postMessage(message);
  }

  private setMode(mode: LiveMode, broadcast: boolean) {
    if (broadcast) this.post({ event: 'mode', data: mode });

    if (this.mode === mode) return;

    this.mode = mode;
    this.modeListeners.forEach((listener) => listener());
  }

  private deliver(message: LiveMessage, broadcast: boolean) {
    if (broadcast) this.post(message);

    if (message.event === 'resync') this.synced = true;

    this.listeners.forEach((listener) => listener(message));
  }

  /** Starts once per tab; callers balance it with `stop`. */
  start() {
    this.users += 1;

    if (this.users > 1) return;

    window.addEventListener('online', this.onOnline);

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(this.channelName);
      this.channel.addEventListener('message', this.onChannelMessage);
      // A follower asks the leader how things stand.
      this.post({ event: 'mode?' });
    }

    if (typeof navigator !== 'undefined' && 'locks' in navigator && this.channel) {
      this.requestLead();
    } else {
      // No Web Locks: every tab holds its own stream.
      this.lead();
    }
  }

  /** Waits for the leader lock; the tab leads while it holds it. */
  private requestLead() {
    const request = new AbortController();

    this.lockRequest = request;
    navigator.locks
      .request(
        this.lockName,
        { signal: request.signal },
        () =>
          new Promise<void>((release) => {
            // Granted after this tab stopped: give it straight back.
            if (this.users === 0 || request.signal.aborted) {
              release();

              return;
            }

            this.releaseLock = release;
            this.lead();
          }),
      )
      // Aborted by `stop` while waiting: this tab no longer wants to lead.
      .catch(() => undefined);
  }

  /** This tab has read everything by itself, at `at` by core's clock. */
  knowUntil(at: number) {
    this.known = { until: at, run: null };
  }

  private lead() {
    if (this.users === 0) return;

    this.leading = true;
    this.open();
  }

  private get address() {
    const address = new URL(this.streamUrl, window.location.href);

    address.protocol = address.protocol.replace('http', 'ws');

    if (this.known) {
      address.searchParams.set('since', String(this.known.until));

      if (this.known.run) address.searchParams.set('run', this.known.run);
    }

    return address;
  }

  /** Asks core for a sign of life now and then; `lost` when none comes. */
  private keepUp(socket: WebSocket, lost: () => void) {
    let answer: ReturnType<typeof setTimeout> | null = null;
    /** When the pings without an answer were sent, by the page's clock that never jumps. */
    const sent: number[] = [];

    const pings = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;

      socket.send(LIVE_PING);
      sent.push(performance.now());
      answer ??= setTimeout(lost, ANSWER_MS);
    }, PING_MS);

    const answered = () => {
      if (answer) clearTimeout(answer);
      answer = null;
    };

    return {
      answered,
      /** When the ping was sent that a pong answers. */
      pinged: () => sent.shift(),
      stop: () => {
        clearInterval(pings);
        answered();
      },
    };
  }

  /**
   * Opens the stream. One that ends is opened again within 3 s, then after 2 s, 4 s … up to 30 s,
   * with jitter: core restarts, the network drops, a laptop sleeps.
   */
  private open() {
    if (this.socket || !this.leading || this.users === 0) return;

    const socket = new WebSocket(this.address);

    const lost = () => {
      if (this.socket !== socket) return;

      this.close();
      this.pollSoon();
      this.scheduleReopen();
    };

    // One that never says hello, connected or not, is as good as none.
    const silent = setTimeout(lost, ANSWER_MS);

    this.pollSoon();

    /** The server on this socket: what its clock showed when the page's showed `asOf`, or before. */
    let server: { run: string; at: number; asOf: number } | null = null;

    const { answered, pinged, stop } = this.keepUp(socket, lost);

    /** All that core told before the ping was there before its answer. */
    const hearPong = () => {
      const at = pinged();

      if (server && at !== undefined)
        this.known = { until: server.at + at - server.asOf, run: server.run };
    };

    this.socket = socket;
    this.release = () => {
      clearTimeout(silent);
      stop();
    };

    socket.addEventListener('message', ({ data }: MessageEvent<unknown>) => {
      if (this.socket !== socket) return;

      answered();

      if (data === LIVE_PONG) {
        hearPong();

        return;
      }

      const message = readMessage(data);

      if (message?.event === 'hello') {
        const { mode, at, run } = message.data;

        clearTimeout(silent);
        // One that hears nothing itself can't say until when this browser knows everything.
        server = mode === 'live' ? { run, at, asOf: performance.now() } : null;
        this.known = server && { until: at, run };
      }

      if (message) this.receive(message);
    });
    socket.addEventListener('close', ({ code, reason }) => {
      if (this.socket !== socket) return;

      const until = Number(reason);

      // Core told everything until then: any server can go on from there.
      if (code === LIVE_REOPEN && server && until > 0) this.known = { until, run: null };

      lost();
    });
  }

  private receive(message: StreamMessage) {
    if (message.event === 'hello') {
      const { mode, resync } = message.data;

      this.retries = 0;
      this.stopPollTimer();
      // Told everything since this tab last read it all, or told now to read it again.
      this.synced = true;

      if (resync) this.deliver({ event: 'resync' }, true);

      this.setMode(mode, true);
    } else if (message.event === 'bye') {
      // The session ended; the app's own 401 handling takes it from here.
      this.leading = false;
      this.close();
      this.setMode('polling', true);
    } else this.deliver(message, true);
  }

  private close() {
    this.release?.();
    this.release = null;
    this.socket?.close();
    this.socket = null;
  }

  private pollSoon() {
    this.pollTimer ??= setTimeout(() => this.setMode('polling', true), REOPEN_MS);
  }

  private stopPollTimer() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private scheduleReopen() {
    if (this.retryTimer || !this.leading) return;

    const delay =
      this.retries === 0
        ? Math.random() * SPREAD_MS
        : Math.min(30_000, 1000 * 2 ** this.retries) * (0.75 + Math.random() / 2);

    this.retries += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  stop() {
    this.users = Math.max(0, this.users - 1);

    if (this.users > 0) return;

    window.removeEventListener('online', this.onOnline);
    this.leading = false;
    this.synced = false;

    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.stopPollTimer();
    this.close();
    this.known = null;
    this.lockRequest?.abort();
    this.lockRequest = null;
    this.releaseLock?.();
    this.releaseLock = null;
    this.channel?.close();
    this.channel = null;
    this.setMode('connecting', false);
  }
}
