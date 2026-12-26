import { MutationObserver, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import { queryClient } from '../queryClient';

const ask = vi.fn<() => Promise<string>>(() => Promise.resolve('answer'));

/** A part of a page that asks appears, and is gone again. */
const appear = async () => {
  const leave = new QueryObserver(queryClient, { queryKey: ['question'], queryFn: ask }).subscribe(
    () => undefined,
  );

  await vi.advanceTimersByTimeAsync(10);
  leave();
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  queryClient.clear();
  ask.mockClear();
  vi.useRealTimers();
});

test('parts of a page that appear one after another ask once', async () => {
  await appear();
  await vi.advanceTimersByTimeAsync(2000);
  await appear();
  expect(ask).toHaveBeenCalledTimes(1);

  await vi.advanceTimersByTimeAsync(5000);
  await appear();
  expect(ask).toHaveBeenCalledTimes(2);
});

test('a part that appears after something was saved asks again', async () => {
  await appear();
  await new MutationObserver(queryClient, { mutationFn: () => Promise.resolve() }).mutate();
  await appear();
  expect(ask).toHaveBeenCalledTimes(2);
});

test("a part that appears in a save's own onSuccess asks again", async () => {
  await appear();
  await new MutationObserver(queryClient, {
    mutationFn: () => Promise.resolve(),
    onSuccess: appear,
  }).mutate();
  expect(ask).toHaveBeenCalledTimes(2);
});

test('a part that appears after a save failed asks again', async () => {
  await appear();
  await new MutationObserver(queryClient, {
    mutationFn: () => Promise.reject(new Error('refused')),
    onError: appear,
  })
    .mutate()
    .catch(() => undefined);
  expect(ask).toHaveBeenCalledTimes(2);
});
