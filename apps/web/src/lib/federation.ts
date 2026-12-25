import { registerRemotes } from '@module-federation/enhanced/runtime';

/** The builds this tab knows: each one's entry by its name. */
const known = new Map<string, string>();

/**
 * Lets this tab load from `remotes`, the web builds of plugins and extensions. One it knows
 * already stays as it is, unless its entry changed.
 */
export const addRemotes = (remotes: { name: string; entry: string }[]) => {
  const changed = remotes.filter(({ name, entry }) => known.get(name) !== entry);

  if (!changed.length) return;

  registerRemotes(
    changed.map(({ name, entry }) => ({ name, entry })),
    { force: changed.some(({ name }) => known.has(name)) },
  );

  for (const { name, entry } of changed) known.set(name, entry);
};
