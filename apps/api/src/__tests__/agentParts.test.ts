import type { DurableObjectState } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { agentTicks } from '~/worker/agents/agentTicks';
import { registration } from '~/worker/agents/registration';
import type { Watched } from '~/worker/live/rooms';

const { watchRoom, unwatchRoom } = vi.hoisted(() => ({
  watchRoom: vi.fn<() => Promise<unknown>>(),
  unwatchRoom: vi.fn<() => Promise<void>>(async () => {}),
}));

vi.mock('cloudflare:workers', () => ({
  env: { DOORBELL: { getByName: () => ({ watchRoom, unwatchRoom }) } },
}));

const conversation = { orgId: 'acme', storageKey: 'assistant:one' };

/** Longer than a copy that got no tick counts as the one that runs. */
const REPLACED_MS = 80_000;

/** A storage that takes longer to set an alarm than to delete one. */
const ticking = () => {
  const alarm: { at: number | null } = { at: null };
  const end = vi.fn<() => void>();

  const storage = z.custom<DurableObjectState['storage']>().parse({
    setAlarm: async (at: number) => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      alarm.at = at;
    },
    deleteAlarm: async () => {
      alarm.at = null;
    },
  });

  return { alarm, end, ticks: agentTicks({ conversation, storage, end }) };
};

const timers = () =>
  process.getActiveResourcesInfo().filter((resource) => resource === 'Timeout').length;

describe('the alarms of an agent', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('are as the last call had them, however long each takes', async () => {
    const { alarm, ticks } = ticking();

    ticks.opens();
    ticks.hasClosed(undefined);
    await vi.advanceTimersByTimeAsync(200);
    expect(alarm.at).toBeNull();
  });

  it('are the other copy’s once it is replaced, until a call comes here all the same', async () => {
    const { alarm, end, ticks } = ticking();
    const next = ticks.goesOn();

    await vi.advanceTimersByTimeAsync(REPLACED_MS);
    await next;
    expect(end).toHaveBeenCalledTimes(1);

    const theirs = alarm.at;

    ticks.hasClosed(undefined);
    await vi.advanceTimersByTimeAsync(200);
    expect(alarm.at).toBe(theirs);

    // Cloudflare sent it here: its alarm was only late, and without one it would never tick again.
    const asked = ticks.ask();

    await vi.advanceTimersByTimeAsync(200);
    await asked;
    expect(alarm.at).toBeGreaterThan(theirs ?? 0);
  });
});

describe('what the doorbell knows of an agent', () => {
  const watched: Watched = { mode: 'live', at: 0, run: 'one', missed: [] };

  it('is asked again until the agent has done what it heard, and leaves no timer behind', async () => {
    const heard = vi.fn<() => Promise<void>>();
    const agent = registration({ conversation, isOpen: () => true, heard });
    const before = timers();

    watchRoom.mockResolvedValue(watched);
    heard.mockRejectedValueOnce(new Error('Postgres is away')).mockResolvedValue();
    agent.opens();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
    agent.update();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(2));
    agent.update();
    agent.update();
    await new Promise((resolve) => setImmediate(resolve));
    expect(watchRoom).toHaveBeenCalledTimes(2);
    expect(timers()).toBeLessThanOrEqual(before);
  });
});
