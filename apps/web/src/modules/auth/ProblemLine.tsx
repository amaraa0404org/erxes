import type { ReactNode } from 'react';

/** Why signing in didn't work, over the ways to do it. */
export const ProblemLine = ({ children }: { children: ReactNode }) => (
  <p
    role="alert"
    className="rounded-lg border border-destructive/25 bg-destructive/5 p-3 text-sm text-destructive-text"
  >
    {children}
  </p>
);
