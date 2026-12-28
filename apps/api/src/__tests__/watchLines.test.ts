import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { type AgentWatchEvent, watchLines } from '~/modules/agents/watchLines';

const BEAT_MS = 20_000;

/** A watch whose events come as the test says. */
const watched = () => {
  const { promise, resolve, reject } = Promise.withResolvers<IteratorResult<AgentWatchEvent>>();
  const leave = vi.fn<() => void>();

  return { lines: watchLines({ next: () => promise }, leave), leave, resolve, reject };
};

/** What an object sends to whoever follows its conversation. */
describe('the lines of a watch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('end when one can’t be written, though nobody said that the reader left', async () => {
    const { lines, leave } = watched();

    const enqueue = vi
      .spyOn(ReadableStreamDefaultController.prototype, 'enqueue')
      .mockImplementation(() => {
        throw new TypeError('the stream is closed');
      });

    await vi.advanceTimersByTimeAsync(3 * BEAT_MS);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    await lines.cancel();
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('end when the events fail, when they are over and when the reader leaves', async () => {
    const failed = watched();
    const over = watched();
    const left = watched();

    failed.reject(new Error('the storage is away'));
    over.resolve({ done: true, value: undefined });
    await expect(failed.lines.getReader().read()).rejects.toThrow('the storage is away');
    expect(await over.lines.getReader().read()).toMatchObject({ done: true });
    await left.lines.cancel();

    for (const { leave } of [failed, over, left]) expect(leave).toHaveBeenCalledTimes(1);

    expect(vi.getTimerCount()).toBe(0);
  });
});
