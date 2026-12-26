import type { Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';

/** A group of rows (`RowList`), under its name and what can be done to all of them. */
export const SecurityRows = ({
  title,
  action,
  children,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <section className="grid gap-2.5">
    {title && (
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {action}
      </div>
    )}
    <div className="overflow-hidden rounded-xl border border-border/80 bg-background shadow-xs dark:bg-sidebar/70">
      {children}
    </div>
  </section>
);

export const RowList = ({ children }: { children: ReactNode }) => (
  <ul className="divide-y divide-border/70">{children}</ul>
);

/** What it is, its state, and the one thing to do about it. */
export const SecurityRow = ({
  icon: RowIcon,
  title,
  badge,
  state,
  action,
}: {
  icon: Icon;
  title: string;
  /** Beside the title, such as "This device". */
  badge?: ReactNode;
  state?: ReactNode;
  action?: ReactNode;
}) => (
  <li className="flex min-h-15 items-center gap-3.5 px-4 py-3 text-sm">
    <RowIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
    <div className="grid min-w-0 flex-1 gap-x-4 gap-y-1 sm:flex sm:items-center">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 sm:w-2/5 sm:shrink-0 lg:w-56">
        <span className="min-w-0 truncate font-medium">{title}</span>
        {badge}
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground empty:hidden sm:flex-1">
        {state}
      </span>
    </div>
    {/* A button wider than this takes room from the state alone, so the states line up. */}
    <div className="flex shrink-0 justify-end empty:hidden sm:min-w-28 sm:empty:flex">{action}</div>
  </li>
);
