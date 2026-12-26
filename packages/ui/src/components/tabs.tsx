import React from 'react';
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { focusOutline } from 'erxes-ui/lib/surfaces';
import { cn } from 'erxes-ui/lib/utils';

const tabsListVariants = cva('relative h-auto text-accent-foreground', {
  variants: {
    variant: {
      underline: 'gap-2 rounded-none border-b border-border bg-transparent px-0 py-1',
      segment: 'w-fit gap-1 rounded-lg bg-muted p-1',
      // Underline tabs set in a bar that draws the rule; the active line lands on it.
      flush: 'flex items-stretch gap-1 rounded-none bg-transparent p-0',
      vertical: 'flex flex-col items-stretch gap-1 rounded-none bg-transparent p-0',
    },
  },
  defaultVariants: {
    variant: 'underline',
  },
});

/** What marks the open tab, sliding from the last one: a line under it, or its raised ground. */
const tabsIndicatorVariants = cva(
  'pointer-events-none absolute left-0 w-(--active-tab-width) translate-x-(--active-tab-left) transition-all duration-200 ease-out-quint motion-reduce:transition-none',
  {
    variants: {
      variant: {
        underline: 'bottom-0 h-0.5 rounded-full bg-primary',
        segment:
          'top-0 h-(--active-tab-height) translate-y-(--active-tab-top) rounded-md bg-background shadow-xs dark:bg-border',
        flush: '-bottom-px h-0.5 rounded-full bg-primary',
        // Its triggers fill in place.
        vertical: 'hidden',
      },
    },
    defaultVariants: { variant: 'underline' },
  },
);

/** The look of a tab, for a link that works as one. */
export const tabsTriggerVariants = cva(
  [
    'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-medium transition-colors motion-reduce:transition-none data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4',
    focusOutline,
  ],
  {
    variants: {
      variant: {
        underline: 'hover:bg-accent data-active:text-primary-text',
        segment:
          'relative z-10 gap-2 text-muted-foreground hover:text-foreground data-active:text-foreground',
        flush: 'rounded-none hover:bg-accent data-active:text-primary-text',
        vertical:
          'h-9 justify-start gap-2.5 rounded-md px-2.5 hover:bg-accent data-active:bg-primary/10 data-active:text-primary-text data-active:hover:bg-primary/10',
        // An underline tab that holds its own close button (3.x's voucher journals): compact,
        // capitalised, bold while open. It renders as a `div` (`render={<div />}`) around the button.
        closable:
          'h-8 gap-2 py-1 pr-1 capitalize hover:bg-accent data-active:font-bold data-active:text-primary-text',
      },
      size: {
        default: 'text-sm',
        sm: 'text-xs',
      },
    },
    defaultVariants: {
      variant: 'underline',
      size: 'default',
    },
  },
);

const tabsContentVariants = cva('focus-visible:outline-hidden', {
  variants: {
    variant: {
      default: '',
      // A panel kept beside the others as its own column (below them on small screens).
      aside: 'border-b bg-background md:border-b-0 md:border-r',
    },
    // A quick fade when the panel shows.
    fade: {
      true: 'not-data-hidden:animate-in not-data-hidden:fade-in-0 not-data-hidden:duration-150 motion-reduce:animate-none',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
});

/**
 * A tab in a strip that isn't a Tabs list: links, menu triggers or draggable tabs, which own
 * their own semantics. `pill` fills the open tab; `raised` lifts it onto the background, as the
 * app tabs in the top bar do.
 */
const tabButtonVariants = cva(
  'flex h-7 shrink-0 items-center gap-1.5 rounded-md text-sm text-muted-foreground hover:text-foreground [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        pill: 'px-2 transition-colors outline-none hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-accent/60 [&_svg]:size-4',
        raised:
          'cursor-default select-none border border-transparent pl-2.5 pr-1 font-medium transition hover:bg-accent/70 [&_svg:not([class*=size-])]:size-4',
      },
      size: { default: '', sm: 'text-xs' },
      active: { true: 'text-foreground' },
      /** Lifted while it is dragged to a new place. */
      dragging: { true: 'z-10 opacity-60' },
      /** Holds its own button and a menu button, side by side. */
      split: { true: 'gap-0' },
    },
    compoundVariants: [
      { variant: 'pill', active: true, className: 'bg-accent font-medium hover:bg-accent' },
      {
        variant: 'raised',
        active: true,
        className: 'border-border bg-background shadow-xs hover:bg-background',
      },
    ],
    defaultVariants: { variant: 'pill' },
  },
);

/**
 * A tab-looking button for a strip that isn't a `Tabs` list.
 * `render` swaps the element, as menu triggers do.
 */
export const TabButton = ({
  render,
  variant,
  size,
  active,
  dragging,
  split,
  className,
  ...props
}: useRender.ComponentProps<'button'> & VariantProps<typeof tabButtonVariants>) =>
  useRender({
    defaultTagName: 'button',
    render,
    props: {
      ...props,
      className: cn(tabButtonVariants({ variant, size, active, dragging, split }), className),
    },
  });

type TTabsVariant = VariantProps<typeof tabsListVariants>['variant'];

const TabsVariantContext = React.createContext<TTabsVariant>('underline');

/** Typed over the tab values, so a change handler gets the caller's value type back. */
const TabsRoot = <Value extends string>(
  props: Omit<TabsPrimitive.Root.Props, 'value' | 'defaultValue' | 'onValueChange'> & {
    value?: Value;
    defaultValue?: Value;
    onValueChange?: (value: Value, eventDetails: TabsPrimitive.Root.ChangeEventDetails) => void;
  },
) => <TabsPrimitive.Root {...props} />;

/** Arrow keys select the tab they land on, as under Radix. */
const TabsList = ({
  className,
  variant,
  activateOnFocus = true,
  children,
  ...props
}: TabsPrimitive.List.Props & VariantProps<typeof tabsListVariants>) => (
  <TabsVariantContext value={variant ?? 'underline'}>
    <TabsPrimitive.List
      activateOnFocus={activateOnFocus}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    >
      {children}
      <TabsPrimitive.Indicator className={tabsIndicatorVariants({ variant })} />
    </TabsPrimitive.List>
  </TabsVariantContext>
);

const TabsTrigger = ({
  className,
  variant,
  size,
  ...props
}: TabsPrimitive.Tab.Props & VariantProps<typeof tabsTriggerVariants>) => {
  const listVariant = React.use(TabsVariantContext);

  return (
    <TabsPrimitive.Tab
      className={cn(tabsTriggerVariants({ variant: variant ?? listVariant, size }), className)}
      {...props}
    />
  );
};

/** An inactive panel carries data-hidden; one kept mounted also gets the hidden attribute. */
const TabsContent = ({
  className,
  variant,
  fade,
  ...props
}: TabsPrimitive.Panel.Props & VariantProps<typeof tabsContentVariants>) => (
  <TabsPrimitive.Panel
    className={cn(tabsContentVariants({ variant, fade }), className)}
    {...props}
  />
);

/**
 * Tabs that switch between panels of one view.
 * Separate lists under one sidebar item are separate routes, not tabs.
 */
export const Tabs = Object.assign(TabsRoot, {
  List: TabsList,
  Trigger: TabsTrigger,
  Content: TabsContent,
});
