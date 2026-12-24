/**
 * Asks about each item in order, one at a time, until one answers: anything but null and
 * undefined. Nothing answers: undefined. With an `ask` that never answers, a loop in order.
 */
export const inTurn = <Item, Answer>(
  items: readonly Item[],
  ask: (item: Item) => Promise<Answer | null | undefined> | Answer | null | undefined,
) =>
  items.reduce<Promise<Answer | null | undefined>>(
    async (before, item) => (await before) ?? (await ask(item)) ?? undefined,
    Promise.resolve(undefined),
  );
