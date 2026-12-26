import { LIVE_PING, LIVE_PONG, LIVE_REOPEN } from '@erxes/core-contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { LiveClient, type LiveMessage, PERSON_STREAM, workspaceStream } from '../liveClient';
import { FakeSocket } from './fakeSocket';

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

/** A tab that heard `hello` two seconds ago, on a clock the test moves. */
const listening = async () => {
  const client = new LiveClient(alone);
  const seen: LiveMessage[] = [];

  client.subscribe((message) => seen.push(message));
  vi.useFakeTimers();
  client.start();
  await vi.advanceTimersByTimeAsync(0);
  FakeSocket.current().hello();
  vi.advanceTimersByTime(2000);

  return { client, seen };
};

/** What the newest stream says the browser knows. */
const known = () => {
  const { searchParams } = new URL(FakeSocket.current().url, 'https://erxes.test');

  return { since: Number(searchParams.get('since')), run: searchParams.get('run') };
};

/** Longer than a browser waits to open an ended stream again. */
const BACK_MS = 3000;

describe('LiveClient (one stream per browser)', () => {
  beforeEach(() => {
    FakeSocket.all = [];
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('navigator', { locks: fakeLocks() });
    vi.stubGlobal(
      'window',
      Object.assign(new EventTarget(), { location: { href: 'https://erxes.test/inbox' } }),
    );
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

    expect(FakeSocket.open()).toHaveLength(1);

    const source = FakeSocket.current();

    source.hello();
    source.tell({ event: 'changed', data: { topics: ['timeline:customer:c1', 'assistant'] } });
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
    FakeSocket.current().hello();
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

    const urls = FakeSocket.open().map((source) => source.url);

    expect(urls.toSorted()).toEqual([
      '/core/v1/stream?erxesOrg=org-a',
      '/core/v1/stream?erxesOrg=org-b',
    ]);

    const northwindStream = FakeSocket.open().find((source) => source.url.endsWith('org-a'));

    northwindStream?.tell({ event: 'changed', data: { topics: ['timeline:customer:c1'] } });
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

    const open = FakeSocket.open();

    expect(open.map((source) => source.url).toSorted()).toEqual([
      '/core/v1/personal/stream',
      '/core/v1/stream?erxesOrg=org-a',
    ]);

    for (const source of open) source.tell({ event: 'changed', data: { topics: ['inbox'] } });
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
    expect(FakeSocket.open()).toHaveLength(1);

    first.stop();
    await tick();

    expect(FakeSocket.open()).toHaveLength(1);
    expect(FakeSocket.all).toHaveLength(2);

    second.stop();
    await tick();
    expect(FakeSocket.open()).toHaveLength(0);
  });

  it('opens a lost stream again, and says until when it heard everything, and from whom', async () => {
    const { client, seen } = await listening();
    const heard = Date.now();

    FakeSocket.current().tell({ event: 'changed', data: { topics: ['assistant'] } });
    vi.advanceTimersByTime(5000);
    FakeSocket.current().end();
    expect(FakeSocket.open()).toHaveLength(0);

    vi.advanceTimersByTime(BACK_MS);
    expect(known()).toEqual({ since: heard, run: 'one' });

    FakeSocket.current().hello(false);
    expect(client.getMode()).toBe('live');
    expect(seen.filter(({ event }) => event === 'resync')).toHaveLength(1);

    client.stop();
  });

  it('heard everything until core closed the stream itself', async () => {
    const { client } = await listening();

    vi.advanceTimersByTime(5000);

    const closed = Date.now();

    FakeSocket.current().end(LIVE_REOPEN);
    vi.advanceTimersByTime(BACK_MS);
    // Any server can go on from there.
    expect(known()).toEqual({ since: closed, run: null });

    client.stop();
  });

  it('takes no other close, and none before hello, for the end of what core had to say', async () => {
    const { client } = await listening();
    const heard = Date.now() - 2000;

    vi.advanceTimersByTime(5000);
    FakeSocket.current().end(1012);
    vi.advanceTimersByTime(BACK_MS);
    expect(known()).toEqual({ since: heard, run: 'one' });

    FakeSocket.current().tell(LIVE_PONG);
    FakeSocket.current().end(LIVE_REOPEN);
    vi.advanceTimersByTime(BACK_MS);
    expect(known()).toEqual({ since: heard, run: 'one' });

    client.stop();
  });

  it('counts on by itself when the computer’s clock is put right', async () => {
    const { client } = await listening();
    const heard = Date.now();

    vi.setSystemTime(heard + 3_600_000);
    FakeSocket.current().tell(LIVE_PONG);
    FakeSocket.current().end();
    vi.advanceTimersByTime(BACK_MS);
    expect(known().since).toBe(heard);

    client.stop();
  });

  it('goes on from what the page has read by itself', async () => {
    const client = new LiveClient(alone);
    const seen: LiveMessage[] = [];

    client.subscribe((message) => seen.push(message));
    client.knowUntil(1234);
    client.start();
    await tick();
    expect(known()).toEqual({ since: 1234, run: null });

    FakeSocket.current().hello(false);
    expect(seen).toEqual([]);

    client.stop();
  });

  it('tells the time of the last message by core’s clock', async () => {
    const client = new LiveClient(alone);

    client.start();
    await tick();
    vi.useFakeTimers();

    const ahead = 90_000;
    const heard = Date.now();

    FakeSocket.current().tell({
      event: 'hello',
      data: { mode: 'live', at: heard + ahead, run: 'one', resync: true },
    });
    FakeSocket.current().end();
    vi.advanceTimersByTime(BACK_MS);
    expect(known().since).toBe(heard + ahead);

    client.stop();
  });

  it('polls only when no stream is back within ten seconds', async () => {
    const { client } = await listening();

    FakeSocket.current().end();

    for (let second = 0; second < 9; second += 1) {
      vi.advanceTimersByTime(1000);
      FakeSocket.open().forEach((socket) => socket.end());
    }

    expect(client.getMode()).toBe('live');

    vi.advanceTimersByTime(1000);
    expect(client.getMode()).toBe('polling');

    while (FakeSocket.open().length === 0) vi.advanceTimersByTime(1000);

    FakeSocket.current().hello(false);
    expect(client.getMode()).toBe('live');

    client.stop();
  });

  it('keeps a stream that answers its pings, and opens another when one goes unanswered', async () => {
    const { client } = await listening();
    const first = FakeSocket.current();

    vi.advanceTimersByTime(23_000);
    expect(first.said).toEqual([LIVE_PING]);
    first.tell(LIVE_PONG);
    vi.advanceTimersByTime(24_000);
    expect(FakeSocket.current()).toBe(first);

    vi.advanceTimersByTime(1000);
    expect(first.said).toHaveLength(2);
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.open()).toHaveLength(0);
    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.current()).not.toBe(first);

    client.stop();
  });

  it('stops for good when the server says the session ended', async () => {
    const client = new LiveClient(alone);

    client.start();
    await tick();
    vi.useFakeTimers();

    FakeSocket.current().tell({ event: 'bye', data: { reason: 'session-expired' } });
    vi.advanceTimersByTime(60_000);

    expect(FakeSocket.open()).toHaveLength(0);
    expect(client.getMode()).toBe('polling');

    client.stop();
  });
});
