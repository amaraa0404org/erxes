import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { LiveClient, type LiveMessage, PERSON_STREAM, workspaceStream } from '../liveClient';

/** EventSource stand-in: the test drives `emit`, `fail` and `close`. */
class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static all: FakeEventSource[] = [];
  readyState = FakeEventSource.OPEN;
  private handlers = new Map<string, ((event: { type: string; data: string }) => void)[]>();

  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }

  addEventListener(name: string, handler: (event: { type: string; data: string }) => void) {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
  }

  emit(name: string, data: unknown = {}) {
    this.handlers
      .get(name)
      ?.forEach((handler) => handler({ type: name, data: JSON.stringify(data) }));
  }

  /** A dropped connection the browser gave up on (HTTP error). */
  fail() {
    this.readyState = FakeEventSource.CLOSED;
    this.emit('error');
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }

  static open() {
    return FakeEventSource.all.filter((source) => source.readyState !== FakeEventSource.CLOSED);
  }

  /** The one open stream. */
  static current() {
    const open = FakeEventSource.open();
    const [source] = open;

    if (!source || open.length > 1) throw new Error(`${open.length} streams are open, not 1`);

    return source;
  }
}

/** Web Locks stand-in: one holder per name, waiting requests in order, abortable. */
const fakeLocks = () => {
  const queues = new Map<string, { grant: () => void; signal?: AbortSignal }[]>();
  const held = new Set<string>();

  const next = (name: string) => {
    const queue = queues.get(name) ?? [];

    while (!held.has(name)) {
      const waiter = queue.shift();

      if (!waiter) return;

      if (waiter.signal?.aborted) continue;

      waiter.grant();
    }
  };

  return {
    request(name: string, options: { signal?: AbortSignal }, callback: () => Promise<void>) {
      return new Promise<void>((resolve, reject) => {
        const grant = () => {
          held.add(name);
          void callback().finally(() => {
            held.delete(name);
            resolve();
            next(name);
          });
        };

        options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        queues.set(name, [...(queues.get(name) ?? []), { grant, signal: options.signal }]);
        next(name);
      });
    },
  };
};

/** The stream of a server with one organisation. */
const alone = workspaceStream(null);

const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('LiveClient (one stream per browser)', () => {
  beforeEach(() => {
    FakeEventSource.all = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('navigator', { locks: fakeLocks() });
    vi.stubGlobal('window', new EventTarget());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('opens one stream for all tabs and relays its messages to the others', async () => {
    const leader = new LiveClient(alone);
    const follower = new LiveClient(alone);
    const seen: LiveMessage[] = [];

    leader.start();
    follower.start();
    follower.subscribe((message) => seen.push(message));
    await tick();

    expect(FakeEventSource.open()).toHaveLength(1);

    const source = FakeEventSource.current();

    source.emit('hello', { mode: 'live' });
    source.emit('changed', { topics: ['timeline:customer:c1', 'assistant'] });
    await tick();

    expect(leader.getMode()).toBe('live');
    expect(follower.getMode()).toBe('live');
    expect(seen).toEqual([
      { event: 'resync' },
      { event: 'changed', data: { topics: ['timeline:customer:c1', 'assistant'] } },
    ]);

    leader.stop();
    follower.stop();
  });

  it('has a tab that joins later fetch once what it missed', async () => {
    const [leader, follower] = [new LiveClient(alone), new LiveClient(alone)];
    const seen: LiveMessage[] = [];

    leader.start();
    await tick();
    FakeEventSource.current().emit('hello', { mode: 'live' });
    await tick();

    follower.subscribe((message) => seen.push(message));
    follower.start();
    await tick();

    expect(follower.getMode()).toBe('live');
    expect(seen).toEqual([{ event: 'resync' }]);

    leader.stop();
    follower.stop();
  });

  it('keeps a stream per organisation, so tabs in two organisations never share signals', async () => {
    const northwind = new LiveClient(workspaceStream('org-a'));
    const tuul = new LiveClient(workspaceStream('org-b'));
    const seenByTuul: LiveMessage[] = [];

    northwind.start();
    tuul.start();
    tuul.subscribe((message) => seenByTuul.push(message));
    await tick();

    const urls = FakeEventSource.open().map((source) => source.url);

    expect(urls.toSorted()).toEqual([
      '/core/v1/stream?erxesOrg=org-a',
      '/core/v1/stream?erxesOrg=org-b',
    ]);

    const northwindStream = FakeEventSource.open().find((source) => source.url.endsWith('org-a'));

    northwindStream?.emit('changed', { topics: ['timeline:customer:c1'] });
    await tick();

    expect(seenByTuul).toEqual([]);

    northwind.stop();
    tuul.stop();
  });

  it('shares the person’s own stream, of no organisation, apart from the organisation’s', async () => {
    const here = new LiveClient(workspaceStream('org-a'));
    const [person, elsewhere] = [new LiveClient(PERSON_STREAM), new LiveClient(PERSON_STREAM)];
    const seen: LiveMessage[] = [];

    for (const client of [here, person, elsewhere]) client.start();
    elsewhere.subscribe((message) => seen.push(message));
    await tick();

    const open = FakeEventSource.open();

    expect(open.map((source) => source.url).toSorted()).toEqual([
      '/core/v1/personal/stream',
      '/core/v1/stream?erxesOrg=org-a',
    ]);

    for (const source of open) source.emit('changed', { topics: ['inbox'] });
    await tick();

    expect(seen).toEqual([{ event: 'changed', data: { topics: ['inbox'] } }]);

    for (const client of [here, person, elsewhere]) client.stop();
  });

  it('hands the stream to another tab when the leader closes', async () => {
    const first = new LiveClient(alone);
    const second = new LiveClient(alone);

    first.start();
    second.start();
    await tick();
    expect(FakeEventSource.open()).toHaveLength(1);

    first.stop();
    await tick();

    expect(FakeEventSource.open()).toHaveLength(1);
    expect(FakeEventSource.all).toHaveLength(2);

    second.stop();
    await tick();
    expect(FakeEventSource.open()).toHaveLength(0);
  });

  it('falls back to polling and reopens a stream the browser gave up on, with backoff', async () => {
    const client = new LiveClient(alone);

    client.start();
    await tick();
    vi.useFakeTimers();

    const first = FakeEventSource.current();

    first.emit('hello', { mode: 'live' });
    first.fail();

    expect(client.getMode()).toBe('polling');
    expect(FakeEventSource.open()).toHaveLength(0);

    // 1 s ± jitter.
    vi.advanceTimersByTime(1600);
    expect(FakeEventSource.open()).toHaveLength(1);

    FakeEventSource.current().emit('hello', { mode: 'live' });
    expect(client.getMode()).toBe('live');

    client.stop();
  });

  it('stops for good when the server says the session ended', async () => {
    const client = new LiveClient(alone);

    client.start();
    await tick();
    vi.useFakeTimers();

    FakeEventSource.current().emit('bye', { reason: 'session-expired' });
    vi.advanceTimersByTime(60_000);

    expect(FakeEventSource.open()).toHaveLength(0);
    expect(client.getMode()).toBe('polling');

    client.stop();
  });
});
