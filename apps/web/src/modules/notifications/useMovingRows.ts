import { useEffect, useState } from 'react';

/** How long a row takes to close, as `moving-row` in styles.css times it. */
const LEAVE_MS = 220;

interface Row<T> {
  item: T;
  /** Came in among rows already on screen, rather than with them or after them. */
  arriving: boolean;
  leaving: boolean;
}

/** `items` as rows, those of `before` that are gone kept in their place and marked. */
const move = <T extends { id: string }>(before: Row<T>[], items: T[]): Row<T>[] => {
  const known = new Set(before.map(({ item }) => item.id));
  const current = new Set(items.map(({ id }) => id));
  const lastKnown = items.findLastIndex(({ id }) => known.has(id));

  const rows = items.map((item, index) => ({
    item,
    arriving: known.has(item.id)
      ? (before.find((row) => row.item.id === item.id)?.arriving ?? false)
      : index < lastKnown || lastKnown < 0,
    leaving: false,
  }));

  before.forEach((row, index) => {
    if (current.has(row.item.id)) return;

    const above = before[index - 1]?.item.id;
    const at = above === undefined ? 0 : rows.findIndex(({ item }) => item.id === above) + 1;

    rows.splice(at, 0, { ...row, leaving: true });
  });

  return rows;
};

const idsOf = (items: { id: string }[]) => items.map(({ id }) => id).join('\n');

/**
 * The rows of a list whose items come and go: one that leaves stays a moment longer, marked, so
 * it can close (`moving-row`), and one that arrives is marked so it can open. A list that shows
 * something else instead takes a new `key`, so its rows don't move as if they had come and gone.
 */
export const useMovingRows = <T extends { id: string }>(items: T[]) => {
  const [shown, setShown] = useState({
    ids: idsOf(items),
    rows: items.map((item): Row<T> => ({ item, arriving: false, leaving: false })),
  });

  const ids = idsOf(items);

  if (ids !== shown.ids) setShown({ ids, rows: move(shown.rows, items) });

  const closing = idsOf(shown.rows.flatMap(({ item, leaving }) => (leaving ? [item] : [])));

  useEffect(() => {
    if (!closing) return;

    const closed = new Set(closing.split('\n'));

    const timer = setTimeout(
      () =>
        setShown((now) => ({
          ...now,
          rows: now.rows.filter(({ item, leaving }) => !leaving || !closed.has(item.id)),
        })),
      LEAVE_MS,
    );

    return () => clearTimeout(timer);
  }, [closing]);

  // What each row says now: a change that moves nothing (read, unread) shows at once.
  const current = new Map(items.map((item) => [item.id, item]));

  return shown.rows.map((row) => ({ ...row, item: current.get(row.item.id) ?? row.item }));
};
