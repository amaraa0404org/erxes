// @vitest-environment happy-dom
// @vitest-environment-options { "settings": { "device": { "prefersReducedMotion": "reduce" } } }
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { actUntil } from '../../../lib/render-in-dom';
import { setupPageRender } from '../../../lib/render-page';
import { type HostSession, HostSessionProvider } from '../../../utils/session';
import { ListFilter, type TListFilterField, useListFilterParams } from '../ListFilter';

const page = setupPageRender();

const TAKEN = 'subject.createdAt';
const FIELDS: TListFilterField[] = [{ path: TAKEN, label: 'Taken', type: 'date' }];

const SESSION: HostSession = {
  user: { id: 'u1', email: 'bat@example.mn', fullName: 'Bat', username: null, avatarUrl: null },
  organization: {
    id: 'o1',
    name: 'Gobi',
    country: 'MN',
    currency: 'MNT',
    currencies: [],
    timezone: 'Asia/Ulaanbaatar',
  },
  permissions: [],
};

const Params = () => <output>{useListFilterParams().filter}</output>;

beforeEach(() => {
  // New Year's Day in Ulaanbaatar, still the old year in UTC.
  vi.useFakeTimers({ now: new Date('2026-12-31T17:00:00Z'), toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

const listAt = async (filter: unknown) => {
  const moved = vi.fn<(event: { searchParams: URLSearchParams }) => void>();

  const container = page(
    <HostSessionProvider session={SESSION}>
      <ListFilter id="orders" fields={FIELDS} />
      <Params />
    </HostSessionProvider>,
    `?advanced=${encodeURIComponent(JSON.stringify(filter))}`,
    moved,
  );

  await actUntil(() => container.textContent.includes('Taken'));

  const said = container.querySelector('output')?.textContent;

  return {
    container,
    sent: said ? (JSON.parse(said) as unknown) : null,
    kept: () => {
      const text = moved.mock.lastCall?.[0].searchParams.get('advanced');

      return text ? (JSON.parse(text) as unknown) : null;
    },
  };
};

const between = (from: string, to: string, more = {}) => [
  { path: TAKEN, op: 'gte', value: from, ...more },
  { path: TAKEN, op: 'lte', value: to, ...more },
];

const zone = 'Asia/Ulaanbaatar';

const lastQuarter = {
  match: 'all',
  rules: [{ match: 'all', rules: between('2026-07-01', '2026-09-30'), period: 'last_quarter' }],
};

/** Opens the chip's value and waits for its menu. */
const openMenu = async (container: HTMLElement, value: string) => {
  const button = [...container.querySelectorAll('button')].find((one) =>
    one.textContent.includes(value),
  );

  act(() => button?.click());
  await actUntil(() => document.querySelector('[cmdk-item]') !== null);

  return [...document.querySelectorAll<HTMLElement>('[cmdk-item]')];
};

describe('a list’s date filter', () => {
  it('reads as its period, and sends the days it is now where the workspace is', async () => {
    const { container, sent } = await listAt(lastQuarter);

    expect(container.textContent).toContain('is in');
    expect(container.textContent).toContain('Last quarter');
    expect(sent).toEqual({
      match: 'all',
      rules: [{ match: 'all', rules: between('2026-10-01', '2026-12-31', { zone }) }],
    });
  });

  it('offers the periods with their days, and keeps the picked one a period', async () => {
    const { container, kept } = await listAt(lastQuarter);
    const items = await openMenu(container, 'Last quarter');

    expect(items.map((item) => item.textContent)).toEqual([
      'TodayJan 1',
      'Last 7 daysDec 26, 2026 – Jan 1, 2027',
      'Last 30 daysDec 3, 2026 – Jan 1, 2027',
      'This weekDec 28, 2026 – Jan 3, 2027',
      'Last weekDec 21 – Dec 27, 2026',
      'This monthJan 1 – Jan 31',
      'Last monthDec 1 – Dec 31, 2026',
      'This quarterJan 1 – Mar 31',
      'Last quarterOct 1 – Dec 31, 2026',
      'This yearJan 1 – Dec 31',
      'Last yearJan 1 – Dec 31, 2026',
    ]);

    act(() => items.find((item) => item.textContent.startsWith('This year'))?.click());
    await actUntil(() => kept() !== null);
    expect(kept()).toEqual({
      match: 'all',
      rules: [{ match: 'all', rules: between('2027-01-01', '2027-12-31'), period: 'this_year' }],
    });
  });

  it('shows days picked before there were periods, and "in the last", in the same menu', async () => {
    const { container, sent } = await listAt({
      match: 'all',
      rules: [{ path: TAKEN, op: 'within_last', value: { amount: 7, unit: 'days' } }],
    });

    expect(container.textContent).toContain('Last 7 days');
    expect(sent).toEqual({ match: 'all', rules: between('2026-12-26', '2027-01-01', { zone }) });

    const picked = await listAt({
      match: 'all',
      rules: [{ match: 'all', rules: between('2026-05-03', '2026-05-09') }],
    });

    expect(picked.container.textContent).toContain('May 3 – May 9, 2026');
  });
});
