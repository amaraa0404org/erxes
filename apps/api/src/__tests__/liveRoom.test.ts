import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { LiveSignal } from '~/modules/live/signals';
import type { Watched } from '~/worker/live/rooms';
import { roomOfPat } from './liveRoom.fixture';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(protected readonly ctx: unknown) {}
  },
}));

/** One of Pat's workspaces has another name: who they are in each stays the same. */
const RENAMED: LiveSignal = { o: 'acme', k: 'person', t: 'workspaces', a: 'pat', e: null };

const CHECK_MS = 60_000;

/** Longer than changes gather. */
const FLUSH_MS = 250;

/** A room of `erxes-live` alone, on a clock of the test's: workerd can't be made to stop in between. */
describe('a room that is told of a person’s workspaces', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('tells its browser once it has read them, also when it slept in between', async () => {
    const { wake, enter, said, alarm } = roomOfPat();
    const room = wake();

    await enter(room);
    await room.tell([RENAMED]);
    expect(alarm.at).toBe(Date.now());

    await wake().alarm();
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(said()).toEqual(['hello', 'workspaces']);
    expect(alarm.at).toBe(Date.now() - FLUSH_MS + CHECK_MS);

    await wake().alarm();
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(said()).toEqual(['hello', 'workspaces']);
  });

  it('says nothing while core can’t tell them, and asks again a minute later', async () => {
    const { wake, enter, said, alarm, recheck } = roomOfPat();
    const room = wake();

    await enter(room);
    await room.tell([RENAMED]);
    recheck.mockRejectedValueOnce(new Error('core is away'));
    await room.alarm();
    expect(alarm.at).toBe(Date.now() + CHECK_MS);
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(said()).toEqual(['hello']);

    await room.alarm();
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(said()).toEqual(['hello', 'workspaces']);
  });

  it('asks once more at once when they changed again while core was asked', async () => {
    const { wake, enter, alarm, recheck } = roomOfPat();
    const room = wake();

    await enter(room);
    await room.tell([RENAMED]);
    recheck.mockImplementationOnce(async () => {
      await room.tell([RENAMED]);

      return [{}];
    });
    await room.alarm();
    expect(alarm.at).toBe(Date.now());

    await room.alarm();
    expect(alarm.at).toBe(Date.now() + CHECK_MS);
  });

  it('says hello once to a browser that comes while it checks', async () => {
    const { wake, enter, said, alarm, recheck, watchRoom, heard } = roomOfPat();
    const room = wake();
    const answer = Promise.withResolvers<Watched>();

    watchRoom.mockReturnValueOnce(answer.promise);

    const entered = enter(room);

    await room.alarm();
    await room.tell([RENAMED]);
    expect(recheck).not.toHaveBeenCalled();
    expect(said()).toEqual([]);

    answer.resolve({ ...heard(), missed: [] });
    expect(await entered).not.toBeNull();
    expect(said()).toEqual(['hello']);

    // What it was told meanwhile isn't lost.
    expect(alarm.at).toBe(Date.now());
    await room.alarm();
    await vi.advanceTimersByTimeAsync(FLUSH_MS);
    expect(said()).toEqual(['hello', 'workspaces']);
  });

  it('greets a browser that came with what the doorbell said last', async () => {
    const { wake, enter, said, last, watchRoom, heard } = roomOfPat();
    const room = wake();
    const answer = Promise.withResolvers<Watched>();

    watchRoom.mockReturnValueOnce(answer.promise);

    const entered = enter(room);

    await room.beginAgain({ mode: 'live', at: Date.now(), run: 'two' });
    answer.resolve({ ...heard('one'), mode: 'polling' });
    await entered;
    expect(said()).toEqual(['hello']);
    expect(last()).toMatchObject({ data: { mode: 'live', run: 'two', resync: true } });
  });
});
