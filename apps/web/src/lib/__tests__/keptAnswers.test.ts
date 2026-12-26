// @vitest-environment happy-dom
import { ORPCError } from '@orpc/client';
import { QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { queryClient } from '../queryClient';

const MINUTE = 60_000;
const queryKey = ['bookings'];

/** Shows the list until the returned function leaves the page. */
const show = (queryFn: () => Promise<string[]>) =>
  new QueryObserver(queryClient, { queryKey, queryFn }).subscribe(() => undefined);

const rows = () => queryClient.getQueryData(queryKey);

describe('answers kept in the tab’s memory', () => {
  beforeEach(() => vi.useFakeTimers());

  afterEach(() => {
    queryClient.clear();
    vi.useRealTimers();
  });

  it('are there for an hour after the page was left, then gone', async () => {
    const leave = show(async () => ['a booking']);

    await vi.advanceTimersByTimeAsync(0);
    leave();

    await vi.advanceTimersByTimeAsync(59 * MINUTE);
    expect(rows()).toEqual(['a booking']);

    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(rows()).toBeUndefined();
  });

  it.each([
    ['core or a plugin', new ORPCError('NOT_ALLOWED', { status: 403 })],
    ['a plugin’s own routes', Object.assign(new Error('Not yours'), { status: 403 })],
  ])('go with the first refusal by %s, which is not asked again', async (_who, refusal) => {
    show(async () => ['a booking'])();
    await vi.advanceTimersByTimeAsync(0);
    expect(rows()).toEqual(['a booking']);

    const ask = vi.fn<() => Promise<string[]>>(async () => {
      throw refusal;
    });

    await vi.advanceTimersByTimeAsync(30 * MINUTE);

    const leave = show(ask);

    await vi.advanceTimersByTimeAsync(0);
    expect(rows()).toBeUndefined();
    expect(queryClient.getQueryState(queryKey)).toMatchObject({ status: 'error', error: refusal });

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(ask).toHaveBeenCalledTimes(1);
    leave();
  });

  it('stay when the server only fails, and it is asked once more', async () => {
    show(async () => ['a booking'])();
    await vi.advanceTimersByTimeAsync(0);

    const ask = vi.fn<() => Promise<string[]>>(async () => {
      throw new Error('Bad gateway');
    });

    const leave = show(ask);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(rows()).toEqual(['a booking']);
    leave();
  });
});
