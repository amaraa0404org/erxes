import type { StreamMessage, StreamTopic, StreamTyping } from '@erxes/core-contract';
import type { LiveSignal } from './hub';

/** Signals arriving close together go out as one message. */
const FLUSH_MS = 200;

/** More distinct topics than this in one flush: tell the browser to refetch everything. */
const MAX_TOPICS_PER_FLUSH = 100;

/** What a stream tells its browser. */
export interface Listening {
  typing: (typing: StreamTyping) => void;
  /** These go out as one message every `FLUSH_MS`. */
  changed: (topic: StreamTopic) => void;
  resync: () => void;
}

export interface Listener {
  /** Whose stream it is: one person or member may have `maxStreamsPerUser` open. */
  key: string;
  /** `isPast`: from before the stream opened. What it changed is told at once. */
  onSignal: (signal: LiveSignal, tell: Listening, isPast?: boolean) => void;
}

/** The way to one browser: Server-Sent Events or a WebSocket. */
export interface Output {
  say: (message: StreamMessage) => void;
  /** Ends it. The browser opens another one, unless it was told `bye`. */
  end: () => void;
}

/** One open stream. A server holds thousands, so it keeps little while nothing changes. */
export class Stream<T extends Listener> implements Listening {
  private topics: Set<StreamTopic> | null = null;
  private isBehind = false;
  private timer: NodeJS.Timeout | null = null;
  private hasLeft = false;

  constructor(
    readonly listener: T,
    readonly output: Output,
    /** Which run of which server the browser hears (`hello`). */
    readonly run: string,
  ) {}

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
  sayNow() {
    if (this.timer) this.flush();
  }

  end() {
    this.sayNow();
    this.output.end();
  }
}
