import type { DurableObjectState } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { LiveSignal } from '~/modules/live/signals';
import type { Heard } from '~/modules/live/stream';
import { keysOfAgent, roomOfAgent } from '~/worker/agents/agentRooms';
import { fanOut } from '~/worker/doorbell/fanOut';

type Kv = DurableObjectState['storage']['kv'];

/** The doorbell's storage, which outlives it. */
const storageOf = () => {
  const kept = new Map<string, unknown>();

  return {
    kept,
    list: () => z.custom<[string, never][]>().parse([...kept]),
    put: vi.fn<Kv['put']>((key, value) => void kept.set(key, value)),
    delete: vi.fn<Kv['delete']>((key) => kept.delete(key)),
  };
};

/** The doorbell's rooms, and what each was told, in order. */
const ring = (storage = storageOf()) => {
  const told: [string, string[] | 'again'][] = [];
  /** How the doorbell said it hears, each time a room began again. */
  const heard: Heard[] = [];
  const answers = { active: 1, fails: false, meanwhile: () => {} };

  const answer = async (name: string, what: string[] | 'again') => {
    if (answers.fails) throw new Error('the room is away');

    told.push([name, what]);
    answers.meanwhile();

    return { active: answers.active };
  };

  const take = vi.fn<() => Promise<void>>(async () => {});

  const rooms = fanOut({
    storage,
    calls: { take },
    roomNamed: (name) => ({
      open: async () => null,
      fetch: async () => new Response(),
      tell: (signals: LiveSignal[]) =>
        answer(
          name,
          signals.map((signal) => (signal.k === 'topic' ? signal.t : signal.k)),
        ),
      beginAgain: (now: Heard) => {
        heard.push(now);

        return answer(name, 'again');
      },
    }),
  });

  return { rooms, storage, told, heard, take, answers };
};

const topic = (o: string, t: string, u?: string[]) => JSON.stringify({ o, k: 'topic', t, u });

const agentOf = (orgId: string, storageKey: string) => ({ orgId, storageKey });

const soon = () => vi.advanceTimersByTimeAsync(20);

/** Its part of the doorbell alone, on a clock of the test's. */
describe('what the doorbell passes on', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('goes to the rooms that hear of it, what comes together in one call', async () => {
    const { rooms, storage, told, take } = ring();

    rooms.begin();
    rooms.watch('org:acme', ['org:acme'], null);
    rooms.watch('person:pat', ['member:acme:pat1', 'person:pat', 'standing:acme'], null);
    storage.put.mockClear();

    rooms.hear(topic('acme', 'chat'));
    rooms.hear(topic('acme', 'inbox', ['pat1']));
    rooms.hear(topic('acme', 'inbox', ['someone']));
    await soon();

    expect(told).toEqual([
      ['org:acme', ['chat', 'inbox', 'inbox']],
      ['person:pat', ['inbox']],
    ]);
    expect(take).toHaveBeenCalledTimes(2);

    // Nobody listens at Globex, so nobody is called; and no signal is written down.
    rooms.hear(topic('globex', 'chat'));
    await soon();
    expect(take).toHaveBeenCalledTimes(2);
    expect(storage.put).not.toHaveBeenCalled();
    expect(rooms.counts()).toEqual({ heard: 4, rooms: 2, agents: 0 });
  });

  it('goes to the open agents that a signal is for, and to them alone', async () => {
    const { rooms, told } = ring();

    const open = [
      agentOf('acme', 'assistant:one'),
      agentOf('acme', 'assistant:two'),
      agentOf('acme', 'employee:bot:one'),
      agentOf('globex', 'assistant:one'),
    ];

    const [one, two, bot, theirs] = open.map(roomOfAgent);

    rooms.begin();
    rooms.watch('org:acme', ['org:acme', 'standing:acme'], null);
    open.forEach((agent) => rooms.watch(roomOfAgent(agent), keysOfAgent(agent), null));
    expect(rooms.counts()).toMatchObject({ rooms: 1, agents: 4 });

    const tellsOf = async (signal: Record<string, unknown>) => {
      told.length = 0;
      rooms.hear(JSON.stringify(signal));
      await soon();

      return told.map(([name]) => name).toSorted();
    };

    expect(await tellsOf({ o: 'acme', k: 'agent-stop', s: 'assistant:one' })).toEqual([one]);
    expect(await tellsOf({ o: 'acme', k: 'agent-evict', s: ['assistant:'] })).toEqual([one, two]);
    expect(await tellsOf({ o: 'globex', k: 'agent-evict', s: [''] })).toEqual([theirs]);
    expect(await tellsOf({ o: 'acme', k: 'standing' })).toEqual([one, two, bot, 'org:acme']);
    // What changed for browsers is nothing to an agent.
    expect(await tellsOf({ o: 'acme', k: 'topic', t: 'chat' })).toEqual(['org:acme']);
  });

  it('is replayed to an agent that opens only when it is for that agent', async () => {
    const { rooms } = ring();
    const agent = agentOf('acme', 'assistant:one');

    const evict = (o: string, s: string[]) =>
      rooms.hear(JSON.stringify({ o, k: 'agent-evict', s }));

    rooms.begin();
    await vi.advanceTimersByTimeAsync(5000);

    const since = Date.now();

    // More than a room is told at once: they would have it begin again.
    for (let index = 0; index <= 1000; index += 1) evict('acme', [`employee:${index}`]);

    evict('globex', ['assistant:one']);
    evict('acme', ['assistant:']);

    const { missed } = rooms.watch(roomOfAgent(agent), keysOfAgent(agent), { since, run: null });

    expect(missed).toEqual([{ o: 'acme', k: 'agent-evict', s: ['assistant:'] }]);
  });

  it('goes to a room no more once it says that it is empty, unless somebody came since', async () => {
    const { rooms, storage, told, answers } = ring();

    rooms.begin();
    rooms.watch('org:acme', ['org:acme'], null);
    answers.active = 0;
    answers.meanwhile = () => void rooms.watch('org:acme', ['org:acme'], null);
    rooms.hear(topic('acme', 'chat'));
    await soon();
    expect(storage.kept.size).toBe(1);

    answers.meanwhile = () => {};

    rooms.hear(topic('acme', 'chat'));
    await soon();
    expect(told).toHaveLength(2);
    expect(storage.kept.size).toBe(0);

    rooms.hear(topic('acme', 'chat'));
    await soon();
    expect(told).toHaveLength(2);
  });

  it('is that every room begins again, once a new doorbell listens', async () => {
    const before = ring();

    before.rooms.begin();

    const { run } = before.rooms.watch('org:acme', ['org:acme'], null);

    before.rooms.watch('org:globex', ['org:globex'], null);
    before.rooms.unwatch('org:globex');

    const { rooms, told } = ring(before.storage);

    expect(rooms.watch('org:initech', ['org:initech'], null)).toMatchObject({ mode: 'polling' });
    rooms.begin();
    await soon();
    expect(told).toEqual([
      ['org:acme', 'again'],
      ['org:initech', 'again'],
    ]);

    // Whoever heard the one before may have missed something.
    const known = { since: Date.now(), run };

    expect(rooms.watch('org:acme', ['org:acme'], known).missed).toBeNull();
  });

  it('is all a browser missed that comes back, of what its room hears', async () => {
    const { rooms } = ring();

    rooms.begin();
    await vi.advanceTimersByTimeAsync(5000);

    const { at, run } = rooms.watch('org:acme', ['org:acme'], null);

    await vi.advanceTimersByTimeAsync(5000);
    rooms.hear(topic('acme', 'chat'));
    rooms.hear(topic('globex', 'chat'));

    const missed = (since: number) =>
      rooms.watch('org:acme', ['org:acme'], { since, run }).missed?.length ?? null;

    expect(missed(at)).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(missed(Date.now())).toBe(0);
    // From before the doorbell listened.
    expect(missed(at - 5000)).toBeNull();
  });

  it('is tried again after a room was away, and then everything may have changed there', async () => {
    const { rooms, told, answers, take } = ring();

    rooms.begin();
    await vi.advanceTimersByTimeAsync(5000);

    const { at, run } = rooms.watch('org:acme', ['org:acme'], null);

    answers.fails = true;
    rooms.hear(topic('acme', 'chat'));
    await vi.advanceTimersByTimeAsync(3500);
    // At once, then after 1 s and 2 s.
    expect(take).toHaveBeenCalledTimes(3);
    answers.fails = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(told).toEqual([['org:acme', 'again']]);

    const known = { since: at, run };

    expect(rooms.watch('org:acme', ['org:acme'], known).missed).toBeNull();
  });

  it('is unknown for as long as the room can’t be told, and no longer', async () => {
    const { rooms, told, answers } = ring();

    rooms.begin();
    await vi.advanceTimersByTimeAsync(5000);

    const { run } = rooms.watch('org:acme', ['org:acme'], null);

    const missedNow = () =>
      rooms.watch('org:acme', ['org:acme'], { since: Date.now(), run }).missed;

    answers.fails = true;
    rooms.hear(topic('acme', 'chat'));
    // It failed after 0, 1, 3 and 7 s, and is tried next after 15.
    await vi.advanceTimersByTimeAsync(12_000);
    expect(missedNow()).toBeNull();

    answers.fails = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(told).toEqual([['org:acme', 'again']]);
    await vi.advanceTimersByTimeAsync(5000);

    const since = Date.now();

    rooms.hear(topic('acme', 'inbox'));
    await vi.advanceTimersByTimeAsync(5000);
    rooms.hear(topic('acme', 'chat'));
    await vi.advanceTimersByTimeAsync(100);
    expect(rooms.watch('org:acme', ['org:acme'], { since, run }).missed).toHaveLength(2);
    expect(missedNow()).toHaveLength(1);
  });

  it('is unknown too to who left a room that couldn’t be told, and comes back', async () => {
    const { rooms, answers } = ring();

    rooms.begin();
    await vi.advanceTimersByTimeAsync(5000);

    const { run } = rooms.watch('org:acme', ['org:acme'], null);

    answers.fails = true;
    rooms.hear(topic('acme', 'chat'));
    await vi.advanceTimersByTimeAsync(5000);

    const known = { since: Date.now(), run };

    rooms.unwatch('org:acme');
    answers.fails = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(rooms.watch('org:acme', ['org:acme'], known).missed).toBeNull();
  });

  it('is nothing while Postgres is lost: each room is told so once, and begins again after', async () => {
    const { rooms, told, heard } = ring();

    rooms.begin();
    await vi.advanceTimersByTimeAsync(5000);

    const { run } = rooms.watch('org:acme', ['org:acme'], null);

    // What waited for the room goes with it.
    rooms.hear(topic('acme', 'chat'));
    rooms.lose();
    rooms.lose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(told).toEqual([['org:acme', 'again']]);
    expect(heard).toMatchObject([{ mode: 'polling', run }]);

    const known = { since: Date.now(), run };

    expect(rooms.watch('org:acme', ['org:acme'], known)).toMatchObject({
      mode: 'polling',
      missed: null,
    });

    rooms.begin();
    await soon();
    expect(told).toHaveLength(2);
    expect(heard[1]).toMatchObject({ mode: 'live' });
    expect(heard[1]?.run).not.toBe(run);
  });
});
