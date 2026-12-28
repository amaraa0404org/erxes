import { LIVE_PING, LIVE_PONG, LIVE_REOPEN } from '@erxes/core-contract';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { LiveClient, type LiveMessage, PERSON_STREAM, workspaceStream } from '../liveClient';
import { fakeLocks } from './fakeLocks';
import { FakeSocket } from './fakeSocket';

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
    vi.restoreAllMocks();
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
    const opened = Date.now() - 2000;

    // Its first ping is answered 300 ms later: what core told in between may still be on its way.
    vi.advanceTimersByTime(23_300);
    FakeSocket.current().tell(LIVE_PONG);
    vi.advanceTimersByTime(5000);
    FakeSocket.current().end();
    expect(FakeSocket.open()).toHaveLength(0);

    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.known()).toEqual({ since: opened + 25_000, run: 'one' });

    FakeSocket.current().hello(false);
    expect(client.getMode()).toBe('live');
    expect(seen.filter(({ event }) => event === 'resync')).toHaveLength(1);

    client.stop();
  });

  it('knows no more for a message that waited while the page slept', async () => {
    const { client } = await listening();
    const opened = Date.now() - 2000;

    vi.advanceTimersByTime(23_000);
    vi.setSystemTime(Date.now() + 600_000);
    FakeSocket.current().tell({ event: 'changed', data: { topics: ['assistant'] } });
    FakeSocket.current().end();
    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.known()).toEqual({ since: opened, run: 'one' });

    client.stop();
  });

  it('knows everything until core ended the stream itself, however late it hears of it', async () => {
    const { client } = await listening();
    const ended = Date.now() + 1000;

    vi.advanceTimersByTime(20_000);
    FakeSocket.current().end(LIVE_REOPEN, String(ended));
    vi.advanceTimersByTime(BACK_MS);
    // Any server can go on from there.
    expect(FakeSocket.known()).toEqual({ since: ended, run: null });

    client.stop();
  });

  it('takes no other close, and none before hello, for the end of what core had to say', async () => {
    const { client } = await listening();
    const opened = { since: Date.now() - 2000, run: 'one' };

    FakeSocket.current().end(1012, String(Date.now()));
    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.known()).toEqual(opened);

    FakeSocket.current().end(LIVE_REOPEN, String(Date.now()));
    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.known()).toEqual(opened);

    FakeSocket.current().hello(false);

    const again = { since: Date.now(), run: 'one' };

    FakeSocket.current().end(LIVE_REOPEN);
    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.known()).toEqual(again);

    client.stop();
  });

  it('knows nothing of what changes while core itself hears nothing', async () => {
    const { client } = await listening();

    FakeSocket.current().hello(false, 'one', 'polling');
    expect(client.getMode()).toBe('polling');

    vi.advanceTimersByTime(23_000);
    FakeSocket.current().tell(LIVE_PONG);
    FakeSocket.current().end();
    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.current().url).toBe('/core/v1/stream');

    client.stop();
  });

  it('counts by core’s clock, whatever the computer’s own does', async () => {
    const client = new LiveClient(alone);

    vi.useFakeTimers();
    client.start();
    await vi.advanceTimersByTimeAsync(0);

    const at = Date.now() + 90_000;

    FakeSocket.current().tell({
      event: 'hello',
      data: { mode: 'live', at, run: 'one', resync: true },
    });
    vi.advanceTimersByTime(25_000);
    vi.setSystemTime(Date.now() - 3_600_000);
    FakeSocket.current().tell(LIVE_PONG);
    FakeSocket.current().end();
    vi.advanceTimersByTime(BACK_MS);
    expect(FakeSocket.known().since).toBe(at + 25_000);

    client.stop();
  });

  it('goes on from what the page has read by itself', async () => {
    const client = new LiveClient(alone);
    const seen: LiveMessage[] = [];

    client.subscribe((message) => seen.push(message));
    client.knowUntil(1234);
    client.start();
    await tick();
    expect(FakeSocket.known()).toEqual({ since: 1234, run: null });

    FakeSocket.current().hello(false);
    expect(seen).toEqual([]);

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

  it('gives up a stream that opens and never says hello, and opens others until one does', async () => {
    const client = new LiveClient(alone);

    vi.useFakeTimers();
    // Halfway through what jitter may add.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    client.start();
    await vi.advanceTimersByTimeAsync(0);

    const first = FakeSocket.current();

    vi.advanceTimersByTime(9000);
    // The connection works, and core still says nothing.
    first.tell(LIVE_PONG);
    expect(FakeSocket.current()).toBe(first);
    vi.advanceTimersByTime(1000);
    expect(first.readyState).toBe(FakeSocket.CLOSED);
    expect(client.getMode()).toBe('polling');

    vi.advanceTimersByTime(1500);
    expect(FakeSocket.all).toHaveLength(2);

    // The second is silent too, and the third waits longer.
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.open()).toHaveLength(0);
    vi.advanceTimersByTime(1900);
    expect(FakeSocket.all).toHaveLength(2);
    vi.advanceTimersByTime(100);
    expect(FakeSocket.all).toHaveLength(3);

    FakeSocket.current().hello();
    expect(client.getMode()).toBe('live');
    vi.advanceTimersByTime(20_000);
    expect(FakeSocket.all).toHaveLength(3);

    client.stop();
  });

  it('gives up one that never even connects', async () => {
    const client = new LiveClient(alone);

    vi.useFakeTimers();
    client.start();
    await vi.advanceTimersByTimeAsync(0);

    const first = FakeSocket.current();

    first.readyState = FakeSocket.CONNECTING;
    vi.advanceTimersByTime(10_000);
    expect(first.readyState).toBe(FakeSocket.CLOSED);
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
