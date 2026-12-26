import { registerRemotes } from '@module-federation/enhanced/runtime';

/** The builds this tab knows: each one's entry by its name. */
const known = new Map<string, string>();

/** The addresses of the scripts that ran in this tab since the first of those builds was added. */
export const ranScripts = new Set<string>();

/** A script's `load` doesn't bubble; on its way down the document hears it. */
const noteScripts = () =>
  document.addEventListener(
    'load',
    ({ target }) => {
      if (target instanceof HTMLScriptElement && target.src) ranScripts.add(target.src);
    },
    true,
  );

/**
 * Lets this tab load from `remotes`, the web builds of plugins and extensions. One it knows
 * already stays as it is, unless its entry changed.
 */
export const addRemotes = (remotes: { name: string; entry: string }[]) => {
  const changed = remotes.filter(({ name, entry }) => known.get(name) !== entry);

  if (!changed.length) return;

  if (!known.size) noteScripts();

  registerRemotes(
    changed.map(({ name, entry }) => ({ name, entry })),
    { force: changed.some(({ name }) => known.has(name)) },
  );

  for (const { name, entry } of changed) known.set(name, entry);
};
