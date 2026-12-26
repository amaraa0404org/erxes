import { EventEmitter } from 'node:events';
import { PersonTopic, StreamTopic } from '@erxes/core-contract';
import type { Duplex } from 'node:stream';
import { perHost, sslOptions } from '@erxes/core-db';
import { Client } from 'pg';
import { z } from 'zod';
import { config } from '~/config';
import { logger } from '~/logger';
import { recentSignals } from './recent';

const log = logger.child({ component: 'live' });

/** What a committed change announces (`core_live_topic`, `core_live_person`). */
const LiveSignal = z.discriminatedUnion('k', [
  /** Topic `t` changed: for everyone in the organisation, or members `u`. */
  z.object({
    o: z.string(),
    k: z.literal('topic'),
    t: StreamTopic,
    u: z.array(z.string()).optional(),
  }),
  /** Stop the run of agent storage `s`'s root conversation, on whichever server runs it. */
  z.object({ o: z.string(), k: z.literal('agent-stop'), s: z.string() }),
  z.object({ o: z.string(), k: z.literal('agent-evict'), s: z.array(z.string()) }),
  /**
   * Member `w` is typing in chat conversation `c` (its thread `t`), as of `at`: for its people
   * `u` (everyone when absent).
   */
  z.object({
    o: z.string(),
    k: z.literal('typing'),
    c: z.string(),
    t: z.string().nullable(),
    w: z.string(),
    at: z.coerce.date(),
    u: z.array(z.string()).optional(),
  }),
  /** Many records changed at once (merge, import): refetch everything. */
  z.object({ o: z.string(), k: z.literal('resync') }),
  /** `t` changed for the person with account `a`, or whose email's SHA-256 is `e`. */
  z.object({
    o: z.string(),
    k: z.literal('person'),
    t: PersonTopic,
    a: z.string().nullable(),
    e: z.string().nullable(),
  }),
]);

export type LiveSignal = z.infer<typeof LiveSignal>;

const parseSignal = (payload: string) => {
  try {
    return LiveSignal.safeParse(JSON.parse(payload)).data ?? null;
  } catch {
    return null;
  }
};

/** Where to LISTEN, and the socket to reach it through (`DbOptions.stream`). */
interface ListenOptions {
  url?: string;
  stream?: () => Duplex;
}

/**
 * One LISTEN connection per API server, shared by every open stream:
 * `signal` for each committed change, `state` when the connection is up or lost, `resync` after a
 * reconnect (notifications sent meanwhile were missed, so clients refetch), `moved` when newer
 * servers took over, and browsers should follow those. On Workers only one core listens; the others
 * get the same from it through `receive`, `setConnected`, `missed` and `setReplaced`
 * (`src/worker/liveRelay.ts`).
 */
class LiveHub extends EventEmitter {
  connected = false;
  /** Newer servers take the calls: this one only finishes what it began. */
  isReplaced = false;
  /** What the server that listens heard lately. */
  readonly recent = recentSignals();
  /**
   * This server, for as long as it runs: another one can't say what its browsers missed. The name of
   * one that started later sorts after it.
   */
  readonly run = `${Date.now()}-${crypto.randomUUID()}`;
  private client: Client | null = null;
  private stopped = false;
  private attempt = 0;

  start({ url = config.live.listenUrl, stream }: ListenOptions = {}) {
    if (!url) {
      log.info('live updates: off (no listen connection; browsers poll)');

      return;
    }

    this.stopped = false;
    void this.connect({ url, stream });
  }

  /** Takes one notification's payload. */
  receive(payload: string) {
    const signal = parseSignal(payload);

    if (signal) {
      this.recent.add(signal);
      this.emit('signal', signal, payload);
    } else log.warn({ payload }, 'live updates: unreadable signal');
  }

  /** Notifications may have been missed: every client refetches. */
  missed() {
    this.emit('resync');
  }

  private async connect(listen: ListenOptions) {
    const { url, stream } = listen;

    const client = new Client({
      connectionString: url,
      ssl: sslOptions(config.data),
      ...(stream ? { stream } : {}),
      application_name: 'erxes-core-live',
      keepAlive: true,
    });

    client.on('notification', (message) => this.receive(message.payload ?? ''));
    client.on('error', (error) => {
      log.error({ err: error }, 'live updates: listen connection error');
    });
    client.on('end', () => {
      if (this.client === client) this.lost(listen);
    });

    try {
      await client.connect();
      await client.query('LISTEN core_live');
      this.client = client;

      const reconnected = this.attempt > 0;

      this.attempt = 0;
      this.recent.setListening(true);
      this.setConnected(true);
      log.info('live updates: listening');

      if (reconnected) this.missed();
    } catch (error) {
      log.error({ err: error }, 'live updates: could not listen');
      await client.end().catch(() => undefined);
      this.lost(listen);
    }
  }

  private lost(listen: ListenOptions) {
    this.client = null;
    this.recent.setListening(false);
    this.setConnected(false);

    if (this.stopped) return;

    // 1 s, 2 s, 4 s … up to 30 s, with jitter so servers don't reconnect in step.
    const delay = Math.min(30_000, 1000 * 2 ** this.attempt) * (0.75 + Math.random() / 2);

    this.attempt += 1;
    setTimeout(() => void this.connect(listen), delay).unref();
  }

  setConnected(connected: boolean) {
    if (this.connected !== connected) {
      this.connected = connected;
      this.emit('state', connected);
    }
  }

  /** Newer servers took over, or no longer do. Browsers' streams end, and open again there. */
  setReplaced(isReplaced: boolean) {
    this.isReplaced = isReplaced;

    if (isReplaced) this.emit('moved');
  }

  async stop() {
    this.stopped = true;

    const client = this.client;

    this.client = null;
    this.setConnected(false);
    await client?.end().catch(() => undefined);
  }
}

const hub = perHost(() => new LiveHub().setMaxListeners(0));

/** This server's hub. */
export const liveHub = () => hub.get();
