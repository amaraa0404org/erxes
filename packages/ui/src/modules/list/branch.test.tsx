// @vitest-environment happy-dom
import { act } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { setupPageRender } from '../../lib/render-page';
import { BranchProvider, useTopBarBranch } from './branch';
import { ListFilterEmpty, useListFilterParams } from './ListFilter';

const page = setupPageRender();

const BRANCH = 'subject.branchId';

const List = () => (
  <>
    <output>{useListFilterParams({ branch: BRANCH }).filter}</output>
    <ListFilterEmpty records="orders" fallback="No orders yet" />
  </>
);

const Report = () => <output>{useTopBarBranch()?.join()}</output>;

const inBranch = (branchIds: string[] | undefined, searchParams = '', screen = <List />) => {
  const followed: boolean[] = [];
  const showAll = vi.fn<() => void>();

  const follow = (narrows: boolean) => {
    followed.push(narrows);

    return () => void followed.splice(followed.indexOf(narrows), 1);
  };

  const container = page(
    <BranchProvider host={{ branchIds, narrows: branchIds !== undefined, follow, showAll }}>
      {screen}
    </BranchProvider>,
    searchParams,
  );

  const said = container.querySelector('output')?.textContent;

  return { container, followed, showAll, filter: said ? (JSON.parse(said) as unknown) : null };
};

const address = (filter: unknown) => `?advanced=${encodeURIComponent(JSON.stringify(filter))}`;

const picked = { path: BRANCH, op: 'in', value: ['b1', 'b2'] };
const open = { path: 'subject.status', op: 'eq', value: 'open' };
const paid = { path: 'subject.status', op: 'eq', value: 'paid' };

describe('a list that follows the top bar’s branch', () => {
  it('adds the branch and the ones under it to its own filter', () => {
    const either = { match: 'any', rules: [open, paid] };

    expect(inBranch(['b1', 'b2']).filter).toEqual({ match: 'all', rules: [picked] });
    expect(inBranch(['b1', 'b2'], address({ match: 'all', rules: [open] })).filter).toEqual({
      match: 'all',
      rules: [picked, open],
    });
    expect(inBranch(['b1', 'b2'], address(either)).filter).toEqual({
      match: 'all',
      rules: [picked, either],
    });
  });

  it('lets its own rule on the branch win, in a group too, and tells the bar', () => {
    const own = {
      match: 'all',
      rules: [{ match: 'any', rules: [{ path: BRANCH, op: 'eq', value: 'b9' }, open] }],
    };

    const { filter, followed } = inBranch(['b1'], address(own));

    expect(filter).toEqual(own);
    expect(followed).toEqual([false]);
  });

  it('shows all branches when none is picked, and still says it follows', () => {
    const { container, filter, followed } = inBranch(undefined);

    expect(filter).toBeNull();
    expect(followed).toEqual([true]);
    expect(container.textContent).toBe('No orders yet');
  });

  it('offers every branch when the picked one has nothing', () => {
    const { container, showAll } = inBranch(['b1']);

    expect(container.textContent).toContain('No orders in this branch');
    act(() => container.querySelector('button')?.click());
    expect(showAll).toHaveBeenCalledOnce();
  });

  it('gives a report the ids, and nothing outside erxes', () => {
    expect(inBranch(undefined, '', <Report />).followed).toEqual([true]);
    expect(page(<Report />).textContent).toBe('');
  });
});
