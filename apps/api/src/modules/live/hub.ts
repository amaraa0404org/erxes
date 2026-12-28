import { EventEmitter } from 'node:events';
import { PersonTopic, StreamTopic } from '@erxes/core-contract';
import type { Duplex } from 'node:stream';
import { inRequest, sslOptions } from '@erxes/core-db';
import { Client } from 'pg';
import { z } from 'zod';
import { config } from '~/config';
import { serverState } from '~/lib/serverState';
import { logger } from '~/logger';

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
  /** The organisation was opened, closed or deleted (`core_standing_changed`). */
  z.object({ o: z.string(), k: z.literal('standing') }),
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
 * servers took over, and browsers should follow those. On Workers the background Durable Object is
 * the one that listens (`src/worker/core.ts`).
 */
class LiveHub extends EventEmitter {
  connected = false;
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

  private receive(payload: string) {
    const signal = parseSignal(payload);

    if (signal) this.emit('signal', signal);
    else log.warn({ payload }, 'live updates: unreadable signal');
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
      this.setConnected(true);
      log.info('live updates: listening');

      // Notifications may have been missed: every client refetches.
      if (reconnected) this.emit('resync');
    } catch (error) {
      log.error({ err: error }, 'live updates: could not listen');
      await client.end().catch(() => undefined);
      this.lost(listen);
    }
  }

  private lost(listen: ListenOptions) {
    this.client = null;
    this.setConnected(false);

    if (this.stopped) return;

    // 1 s, 2 s, 4 s … up to 30 s, with jitter so servers don't reconnect in step.
    const delay = Math.min(30_000, 1000 * 2 ** this.attempt) * (0.75 + Math.random() / 2);

    this.attempt += 1;
    setTimeout(() => void this.connect(listen), delay).unref();
  }

  private setConnected(connected: boolean) {
    if (this.connected !== connected) {
      this.connected = connected;
      this.emit('state', connected);
    }
  }

  async stop() {
    this.stopped = true;

    const client = this.client;

    this.client = null;
    this.setConnected(false);
    await client?.end().catch(() => undefined);
  }
}

/** What a Worker's request hears: nothing. No listener stays behind when the request ends. */
class SilentHub extends LiveHub {
  override on() {
    return this;
  }

  override once() {
    return this;
  }
}

const silent = new SilentHub();

/** The hub of the server that listens here, also for what is kept beside requests. */
export const serverHub = serverState(() => new LiveHub().setMaxListeners(0));

/** The hub for whoever asks: this server's, or a silent one in a Worker's request, which polls. */
export const liveHub = () => (inRequest() ? silent : serverHub());
