import { tabsTriggerVariants } from 'erxes-ui/components/tabs';
import { cn } from 'erxes-ui/lib/utils';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';

/** One page of a `PageTabs` strip: name, address, whether it is open. */
export interface PageTab {
  name: string;
  to: string;
  active: boolean;
}

/**
 * Pages that belong together, as tabs under their shared `PageHeader`.
 * Each tab is a link to a page with an address of its own; the strip scrolls sideways on a
 * narrow screen and keeps the open tab in sight. `label` names the strip for screen readers.
 * Panels of one page are `Tabs`.
 */
export const PageTabs = ({ label, tabs }: { label: string; tabs: PageTab[] }) => {
  const open = useRef<HTMLAnchorElement>(null);
  const current = tabs.find((tab) => tab.active)?.to;

  useEffect(() => {
    if (current) open.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  return (
    <nav
      aria-label={label}
      className="flex h-9 flex-none gap-1 overflow-x-auto border-b bg-background px-1 hide-scroll"
    >
      {tabs.map(({ name, to, active }) => (
        <Link
          key={to}
          ref={active ? open : undefined}
          to={to}
          aria-current={active ? 'page' : undefined}
          data-active={active || undefined}
          className={cn(
            tabsTriggerVariants({ variant: 'flush' }),
            'relative flex-none text-muted-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:scale-x-0 after:rounded-full after:bg-primary after:transition-transform after:duration-200 after:ease-out-quint hover:text-foreground motion-reduce:after:transition-none data-active:after:scale-x-100',
          )}
        >
          {name}
        </Link>
      ))}
    </nav>
  );
};
