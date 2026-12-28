import type { AppEvent } from '@erxes/plugin-sdk/integrations';
import { z } from 'zod';
import { DISPATCHES } from './apps/discordEvents';

const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';

/** GUILDS, GUILD_MESSAGES and MESSAGE_CONTENT (a privileged intent the bot must have on). */
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15);

/**
 * How often the sessions follow connections that start or stop listening: what a channel's
 * people write before the bot's session opens is not delivered, as Discord replays nothing.
 */
export const REFRESH_MS = 15_000;

/** Why a session is closed here to open anew: Discord asked for it, or answers no more. */
const ANEW = 4000;

/** 4004: the token was refused; 4014: the Message Content intent is off. */
const REFUSED = new Set([4004, 4014]);

const Frame = z.object({
  op: z.number(),
  // Discord leaves it out of the answer to a heartbeat.
  d: z.unknown().optional(),
  s: z.number().nullable().optional(),
  t: z.string().nullable().optional(),
});

const Hello = z.object({ heartbeat_interval: z.number() });

const jsonOf = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** A subscription that listens on a Discord connection. */
export interface DiscordTarget {
  orgId: string;
  subscriptionId: string;
}

/** The same, with its bot's token. */
export interface ListeningTarget extends DiscordTarget {
  token: string;
}

type Say = (facts: Record<string, unknown>, message: string) => void;

interface Gateway {
  loadTargets: () => Promise<ListeningTarget[]>;
  /** Takes a message for each subscription its bot serves. Another server may take the same one. */
  publish: (targets: DiscordTarget[], event: AppEvent) => Promise<unknown>;
  log: { warn: Say; error: Say };
  gatewayUrl?: string | undefined;
}

/** One bot's gateway session. */
class Session {
  targets: DiscordTarget[] = [];
  private socket: WebSocket | null = null;
  private heartbeat: NodeJS.Timeout | undefined;
  private reopening: NodeJS.Timeout | undefined;
  private isAnswered = true;
  private sequence: number | null = null;
  private attempt = 0;

  constructor(
    private readonly token: string,
    private readonly gateway: Gateway,
  ) {}

  open() {
    const socket = new WebSocket(this.gateway.gatewayUrl ?? GATEWAY);

    this.socket = socket;
    socket.addEventListener('message', (event) => {
      if (this.socket === socket) this.onFrame(String(event.data));
    });
    socket.addEventListener('close', (event) => {
      if (this.socket === socket) this.onClose(event.code);
    });
    socket.addEventListener('error', () => {
      if (this.socket === socket) this.gateway.log.warn({}, 'discord gateway: connection error');
    });
  }

  isOpen() {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  private send(payload: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(payload));
  }

  private onFrame(raw: string) {
    const frame = Frame.safeParse(jsonOf(raw)).data;

    if (!frame) return;

    if (typeof frame.s === 'number') this.sequence = frame.s;

    if (frame.op === 10) this.hello(frame.d);
    else if (frame.op === 11) this.isAnswered = true;
    else if (frame.op === 1) this.send({ op: 1, d: this.sequence });
    else if (frame.op === 7 || frame.op === 9) this.openAnew();
    else if (frame.op === 0 && frame.t === 'READY') this.attempt = 0;
    else if (frame.op === 0 && frame.t) this.receive(frame.t, frame.d);
  }

  private receive(type: string, data: unknown) {
    const event = DISPATCHES[type]?.(data);

    if (!event) return;

    this.gateway.publish(this.targets, event).catch((error: unknown) => {
      this.gateway.log.error({ err: error }, 'discord gateway: message not published');
    });
  }

  private hello(data: unknown) {
    const interval = Hello.safeParse(data).data?.heartbeat_interval;

    if (interval === undefined) return;

    const beat = () => {
      // Its last beat got no answer: the connection is dead, whatever its socket says.
      if (!this.isAnswered) {
        this.openAnew();

        return;
      }

      this.isAnswered = false;
      this.send({ op: 1, d: this.sequence });
      this.heartbeat = setTimeout(beat, interval);
      this.heartbeat.unref();
    };

    this.isAnswered = true;
    // Discord asks for the first beat at a random point of the first interval.
    this.heartbeat = setTimeout(beat, interval * Math.random());
    this.heartbeat.unref();
    this.send({
      op: 2,
      d: {
        token: this.token,
        intents: INTENTS,
        properties: { os: 'linux', browser: 'erxes', device: 'erxes' },
      },
    });
  }

  /** A dead connection may never say that it closed. */
  private openAnew() {
    const { socket } = this;

    this.onClose(ANEW);
    socket?.close(ANEW);
  }

  private onClose(code: number) {
    clearTimeout(this.heartbeat);
    this.socket = null;

    // It stays closed until the connection's token changes.
    if (REFUSED.has(code)) {
      this.gateway.log.warn({ code }, 'discord gateway: the bot token or its intents were refused');

      return;
    }

    const delay = Math.min(60_000, 2000 * 2 ** this.attempt);

    this.attempt += 1;
    this.reopening = setTimeout(() => this.open(), delay);
    this.reopening.unref();
  }

  close() {
    const { socket } = this;

    clearTimeout(this.heartbeat);
    clearTimeout(this.reopening);
    this.socket = null;
    socket?.close(1000);
  }
}

/** A name for a token that may be kept and compared: the token itself is a secret. */
const nameOf = async (token: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));

  return Buffer.from(digest).toString('hex');
};

/**
 * Keeps one gateway session per Discord bot that something listens on, following connections as
 * they start and stop listening (`refresh`). A message that arrives on two servers is published
 * once (the event's dedupe key).
 */
export const discordSessions = (gateway: Gateway) => {
  const sessions = new Map<string, Session>();
  /** Rises when all are closed: a refresh under way then opens none. */
  let closings = 0;

  const byBot = async () => {
    const targets = await gateway.loadTargets();

    const named = await Promise.all(
      targets.map(async (target) => ({ target, bot: await nameOf(target.token) })),
    );

    return Map.groupBy(named, ({ bot }) => bot);
  };

  const sessionOf = (bot: string, token: string) => {
    const known = sessions.get(bot);

    if (known) return known;

    const session = new Session(token, gateway);

    sessions.set(bot, session);
    session.open();

    return session;
  };

  return {
    refresh: async () => {
      const before = closings;
      const bots = await byBot();

      if (closings !== before) return;

      for (const [bot, session] of sessions)
        if (!bots.has(bot)) {
          session.close();
          sessions.delete(bot);
        }

      for (const [bot, [first, ...others]] of bots)
        if (first)
          sessionOf(bot, first.target.token).targets = [first, ...others].map(
            ({ target: { orgId, subscriptionId } }) => ({ orgId, subscriptionId }),
          );
    },
    close: () => {
      closings += 1;

      for (const session of sessions.values()) session.close();

      sessions.clear();
    },
    /** How many bots something listens on. */
    bots: () => sessions.size,
    /** How many of them are connected. */
    open: () => [...sessions.values()].filter((session) => session.isOpen()).length,
  };
};
