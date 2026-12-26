import { useEffect } from 'react';

/** The pages open now with unsaved changes, and whether the browser keeps them. */
const unsaved = new Map<symbol, { kept: boolean }>();

/** Whether a page open now has unsaved changes. */
export const hasUnsavedChanges = () => unsaved.size > 0;

/** Whether leaving the page open now loses changes: those that aren't `kept`. */
export const losesChanges = () => [...unsaved.values()].some(({ kept }) => !kept);

/**
 * While `dirty`, closing the page's app tab asks first; going back, reloading or closing the
 * browser tab does too, unless the changes are `kept` in the browser and come back on their own.
 */
export const useLeaveWarning = (dirty: boolean, { kept = false } = {}) =>
  useEffect(() => {
    if (!dirty) return;

    const mark = Symbol('unsaved');
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();

    unsaved.set(mark, { kept });

    if (!kept) window.addEventListener('beforeunload', warn);

    return () => {
      unsaved.delete(mark);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty, kept]);
