import { EventEmitter } from 'node:events';
import type { Duplex } from 'node:stream';
import { inRequest, sslOptions } from '@erxes/core-db';
import { config } from '~/config';
import { serverState } from '~/lib/serverState';
import { logger } from '~/logger';
import { openEar } from './ear';
import { recentSignals } from './recent';
import { parseSignal } from './signals';

const log = logger.child({ component: 'live' });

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
  /** What it heard lately. */
  readonly recent = recentSignals();
  /** This server, for as long as it runs: another one can't say what its browsers missed. */
  readonly run: string = crypto.randomUUID();
  private ear: ReturnType<typeof openEar> | null = null;
  /** Something may have been said that it didn't hear. */
  private isBehind = false;

  start({ url = config.live.listenUrl, stream }: ListenOptions = {}) {
    if (!url) {
      log.info('live updates: off (no listen connection; browsers poll)');

      return;
    }

    this.ear = openEar(
      {
        connectionString: url,
        ssl: sslOptions(config.data),
        ...(stream ? { stream } : {}),
        application_name: 'erxes-core-live',
      },
      {
        signal: (payload) => this.receive(payload),
        listening: () => this.listens(),
        lost: (error) => this.lost(error),
      },
    );
  }

  private receive(payload: string) {
    const signal = parseSignal(payload);

    if (signal) {
      this.recent.add(signal);
      this.emit('signal', signal);
    } else log.warn({ payload }, 'live updates: unreadable signal');
  }

  private listens() {
    const wasBehind = this.isBehind;

    this.isBehind = false;
    this.recent.setListening(true);
    this.setConnected(true);
    log.info('live updates: listening');

    // Notifications may have been missed: every client refetches.
    if (wasBehind) this.emit('resync');
  }

  private lost(error: unknown) {
    log.error({ err: error }, 'live updates: not listening');
    this.isBehind = true;
    this.recent.setListening(false);
    this.setConnected(false);
  }

  private setConnected(connected: boolean) {
    if (this.connected !== connected) {
      this.connected = connected;
      this.emit('state', connected);
    }
  }

  async stop() {
    const { ear } = this;

    this.ear = null;
    this.setConnected(false);
    await ear?.close();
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
