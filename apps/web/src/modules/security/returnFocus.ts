import { createContext } from 'react';

/**
 * Finds where on the page the keyboard goes on after a dialog that another one led to: what that
 * one was opened from is gone with it. Null inside a dialog.
 */
export const ReturnFocusContext = createContext<(() => HTMLElement | null) | null>(null);
