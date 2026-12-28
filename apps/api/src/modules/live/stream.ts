import type { StreamMessage, StreamTopic, StreamTyping } from '@erxes/core-contract';
import type { LIVE_MODES } from '@erxes/core-db/enums';
import { type Guest, hear, type Members } from './guests';
import type { LiveSignal } from './signals';

/** Signals arriving close together go out as one message. */
const FLUSH_MS = 200;

/** More distinct topics than this in one flush: tell the browser to refetch everything. */
const MAX_TOPICS_PER_FLUSH = 100;

/** Guests asked about in one go (`recheck`). */
export const RECHECKED_AT_ONCE = 500;

/**
 * Why a stream must end. `reconnect`: the cookie it opened with has expired, but requests since may
 * have renewed it, so the browser reconnects with the cookie it has now and core checks that one.
 */
type EndReason = 'reconnect' | 'session-ended' | 'member-inactive';

/** What a guest is now (`recheck`): one whose stream must end, or whom a person is by workspace. */
export interface Checked {
  end?: EndReason;
  members?: Members;
}

/** What a stream tells its browser. */
export interface Listening {
  typing: (typing: StreamTyping) => void;
  /** These go out as one message every `FLUSH_MS`. */
  changed: (topic: StreamTopic) => void;
  resync: () => void;
  /** Ends the stream once it said everything; the browser opens another one. */
  end: () => void;
}

/** The way to one browser: Server-Sent Events or a WebSocket. */
export interface Output {
  say: (message: StreamMessage) => void;
  /** Ends it. The browser opens another one, unless it was told `bye`. */
  end: () => void;
}

/** The server a stream hears: whether it listens, its clock, and its name (`Known`). */
export interface Heard {
  mode: (typeof LIVE_MODES)[number];
  at: number;
  run: string;
}

const isSame = (a: Members, b: Members) => {
  const orgIds = Object.keys(a);

  return orgIds.length === Object.keys(b).length && orgIds.every((orgId) => a[orgId] === b[orgId]);
};

/** One open stream. A server holds thousands, so it keeps little while nothing changes. */
export class Stream implements Listening {
  private topics: Set<StreamTopic> | null = null;
  private isBehind = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private hasLeft = false;

  constructor(
    public guest: Guest,
    private readonly output: Output,
  ) {}

  /**
   * Begins with what the browser `missed`, null when nobody can say. It counts from `hello` on, so it
   * has heard these by then.
   */
  begin(heard: Heard, missed: LiveSignal[] | null) {
    missed?.forEach((signal) => hear(this.guest, signal, this, true));
    this.sayNow();
    this.greet(heard, missed === null);
  }

  greet(heard: Heard, resync: boolean) {
    this.output.say({ event: 'hello', data: { ...heard, resync } });
  }

  /**
   * The server listens again: what changed meanwhile is unknown, so the browser refetches everything
   * and counts from now on. Or it no longer does, and the browser polls.
   */
  beginAgain(heard: Heard) {
    if (heard.mode === 'live') this.output.say({ event: 'resync' });

    this.greet(heard, false);
  }

  /** Takes what the guest is now. */
  learn({ end, members }: Checked) {
    if (end) {
      if (end !== 'reconnect') this.output.say({ event: 'bye', data: { reason: end } });

      this.end();
    } else if (members && this.guest.kind === 'person' && !isSame(this.guest.members, members)) {
      this.guest = { ...this.guest, members };
      this.changed('workspaces');
    }
  }

  /** Typing goes out at once: it is stale by the next flush. */
  typing(data: StreamTyping) {
    this.output.say({ event: 'typing', data });
  }

  changed(topic: StreamTopic) {
    this.topics ??= new Set();
    this.topics.add(topic);
    this.soon();
  }

  resync() {
    this.isBehind = true;
    this.soon();
  }

  private soon() {
    if (!this.hasLeft) this.timer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  private flush() {
    const topics = [...(this.topics ?? [])];
    const isBehind = this.isBehind || topics.length > MAX_TOPICS_PER_FLUSH;

    this.clear();
    this.output.say(isBehind ? { event: 'resync' } : { event: 'changed', data: { topics } });
  }

  private clear() {
    if (this.timer) clearTimeout(this.timer);

    this.timer = null;
    this.topics = null;
    this.isBehind = false;
  }

  /** Nobody hears it any more. */
  leave() {
    this.hasLeft = true;
    this.clear();
  }

  /** Says everything it still holds. */
  private sayNow() {
    if (this.timer) this.flush();
  }

  end() {
    this.sayNow();
    this.leave();
    this.output.end();
  }
}
