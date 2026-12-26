// @vitest-environment happy-dom
import { act, useState } from 'react';
import { describe, expect, it } from 'vite-plus/test';
import { setupPageRender } from '../../../lib/render-page';
import { RecordCount } from './RecordCount';

const render = setupPageRender();

/** A list whose button stands in for its count arriving. */
const List = () => {
  const [total, setTotal] = useState<number>();

  return (
    <>
      <RecordCount totalCount={total} />
      <button type="button" onClick={() => setTotal(122)}>
        Answer
      </button>
    </>
  );
};

describe('RecordCount', () => {
  it('shows the count in the place its skeleton had', () => {
    const list = render(<List />);
    const place = list.firstElementChild;

    expect(place?.querySelector('[data-slot="skeleton"]')).not.toBeNull();

    act(() => list.querySelector('button')?.click());

    expect(list.firstElementChild).toBe(place);
    expect(place?.textContent).toBe('122 records');
    expect(list.querySelector('[data-slot="skeleton"]')).toBeNull();
  });
});
