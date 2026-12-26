// @vitest-environment happy-dom
import { createStore, Provider } from 'jotai';
import { type OnUrlUpdateFunction, withNuqsTestingAdapter } from 'nuqs/adapters/testing';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { withoutBranch } from '../branchAddress';
import { useBranchChoice } from '../branchChoice';

let root: Root | undefined;

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

const close = () => act(() => root?.unmount());

afterEach(() => {
  close();
  window.localStorage.clear();
});

/** The branch on a page at an address; `settles` as on a screen that follows it. */
const openAt = async (searchParams: string, settles = true) => {
  const seen: { now?: ReturnType<typeof useBranchChoice> } = {};
  const moved = vi.fn<OnUrlUpdateFunction>();

  const Page = () => {
    seen.now = useBranchChoice();

    return null;
  };

  root = createRoot(document.createElement('div'));
  await act(async () =>
    root?.render(
      createElement(
        withNuqsTestingAdapter({ searchParams, onUrlUpdate: moved, hasMemory: true }),
        null,
        createElement(Provider, { store: createStore() }, createElement(Page)),
      ),
    ),
  );

  if (settles) await act(async () => seen.now?.settle());

  return {
    picked: () => seen.now?.picked,
    choose: (branchId: string | null) => act(async () => seen.now?.choose(branchId)),
    address: () => moved.mock.lastCall?.[0].searchParams.get('inBranch') ?? null,
    moved,
  };
};

describe('the top bar’s branch', () => {
  it('starts at all branches, and says so in the address without a step back', async () => {
    const page = await openAt('?view=v1');

    expect(page.picked()).toBeNull();
    await vi.waitFor(() => expect(page.address()).toBe('all'));
    expect(page.moved.mock.lastCall?.[0]).toMatchObject({ options: { history: 'replace' } });
    expect(page.moved.mock.lastCall?.[0].searchParams.get('view')).toBe('v1');
  });

  it('leaves the address of other screens alone', async () => {
    const page = await openAt('', false);

    await page.choose('b1');
    expect(page.picked()).toBe('b1');
    expect(page.moved).not.toHaveBeenCalled();
  });

  it('is there again on this device', async () => {
    const page = await openAt('');

    await page.choose('b1');
    await vi.waitFor(() => expect(page.address()).toBe('b1'));
    close();
    expect((await openAt('')).picked()).toBe('b1');
  });

  it('is the shared link’s, which may be all branches', async () => {
    await (await openAt('')).choose('mine');
    close();
    expect((await openAt('?inBranch=theirs')).picked()).toBe('theirs');
    close();
    expect((await openAt('?inBranch=all')).picked()).toBeNull();
  });

  it('starts over from an odd address', async () => {
    expect((await openAt('?inBranch=%3Cscript%3E', false)).picked()).toBeNull();
  });
});

describe('an address kept to come back to', () => {
  it('leaves the branch out and the rest as it was', () => {
    expect(withoutBranch('?inBranch=all')).toBe('');
    expect(withoutBranch('?view=v1&inBranch=b1')).toBe('?view=v1');
    expect(withoutBranch('?advanced=%7B%22a%22%7D')).toBe('?advanced=%7B%22a%22%7D');
    expect(withoutBranch('')).toBe('');
  });
});
