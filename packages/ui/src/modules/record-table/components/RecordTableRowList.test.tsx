// @vitest-environment happy-dom
import { act } from 'react';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { describe, expect, it } from 'vite-plus/test';
import { setupDomRender } from '../../../lib/render-in-dom';
import { RecordTable } from './RecordTable';
import type { RecordTableColumnDef } from './RecordTableProvider';

const render = setupDomRender();

interface Contact {
  id: string;
}

const columns: RecordTableColumnDef<Contact>[] = [
  { id: 'name', cell: ({ row }) => <span>{row.original.id}</span> },
];

const showList = (count: number) =>
  render(
    <JotaiProvider store={createStore()}>
      <RecordTable.Provider
        columns={columns}
        data={Array.from({ length: count }, (_, index) => ({ id: `contact-${index}` }))}
      >
        <RecordTable>
          <RecordTable.Body>
            <RecordTable.RowList />
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.Provider>
    </JotaiProvider>,
  );

const drawn = () => document.querySelectorAll('tbody tr[data-record-id]').length;

describe('RecordTable.RowList', () => {
  it('draws a first page of 100 records only near the screen, at its full height', () => {
    showList(100);

    expect(drawn()).toBeGreaterThan(20);
    expect(drawn()).toBeLessThan(70);

    const kept = [...document.querySelectorAll<HTMLElement>('tbody tr[aria-hidden]')].map((gap) =>
      Number(/\* (\d+)\)/.exec(gap.style.getPropertyValue('--gap-height'))?.[1]),
    );

    expect(kept.reduce((sum, rows) => sum + rows, drawn())).toBe(100);
  });

  it('draws every row of a short list', () => {
    showList(40);

    expect(drawn()).toBe(40);
  });

  it('prints every row', () => {
    showList(100);
    act(() => void window.dispatchEvent(new Event('beforeprint')));

    expect(drawn()).toBe(100);

    act(() => void window.dispatchEvent(new Event('afterprint')));

    expect(drawn()).toBeLessThan(70);
  });
});
