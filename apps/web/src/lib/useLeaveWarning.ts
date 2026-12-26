import { useEffect } from 'react';

/** What is open now that may have unsaved changes, and whether the browser keeps them. */
const unsaved = new Map<symbol, { kept: boolean; changed: () => boolean }>();

const isChanged = () => true;

/** Whether a page open now has unsaved changes. */
export const hasUnsavedChanges = () => [...unsaved.values()].some(({ changed }) => changed());

/** Whether leaving the page open now loses changes: those that aren't `kept`. */
export const losesChanges = () =>
  [...unsaved.values()].some(({ kept, changed }) => !kept && changed());

const watch = (kept: boolean, changed: () => boolean) => {
  const mark = Symbol('unsaved');

  const warn = (event: BeforeUnloadEvent) => {
    if (changed()) event.preventDefault();
  };

  unsaved.set(mark, { kept, changed });

  if (!kept) window.addEventListener('beforeunload', warn);

  return () => {
    unsaved.delete(mark);
    window.removeEventListener('beforeunload', warn);
  };
};

/**
 * While `dirty`, closing the page's app tab asks first; going back, reloading or closing the
 * browser tab does too, unless the changes are `kept` in the browser and come back on their own.
 */
export const useLeaveWarning = (dirty: boolean, { kept = false } = {}) =>
  useEffect(() => (dirty ? watch(kept, isChanged) : undefined), [dirty, kept]);

/** `useLeaveWarning` for what only `changed()` can tell, at the moment of leaving. */
export const useLeaveCheck = (changed: () => boolean) =>
  useEffect(() => watch(false, changed), [changed]);
