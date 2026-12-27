import React from 'react';

import { cva, type VariantProps } from 'class-variance-authority';

import { Input } from './input';
import { Textarea } from './textarea';
import { cn } from 'erxes-ui/lib/utils';

const groupVariants = cva(
  [
    'group/input-group relative flex w-full min-w-0 items-center bg-background shadow-xs transition duration-150 ease-out-quad has-[>textarea]:h-auto has-[>:is(input,textarea):focus-visible]:shadow-focus has-[>:is(input,textarea):disabled]:opacity-50 has-[>[aria-invalid=true]]:shadow-destructive has-[>[aria-invalid=true]:focus-visible]:shadow-focus-destructive',
    // The addon takes the field's padding on its side.
    'has-[>[data-align=start]]:[&>:is(input,textarea)]:pl-1.5 has-[>[data-align=end]]:[&>:is(input,textarea)]:pr-1.5',
  ],
  {
    variants: {
      size: {
        default: 'h-7 rounded-md',
        /** `Input`'s `xl`, which the field inside takes too. */
        xl: 'h-11 rounded-lg',
      },
    },
    defaultVariants: { size: 'default' },
  },
);

const InputGroupRoot = ({
  className,
  size,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof groupVariants>) => (
  <div className={cn(groupVariants({ size }), className)} {...props} />
);

const addonVariants = cva(
  'flex h-full shrink-0 items-center text-sm text-muted-foreground [&>svg]:shrink-0 [&>svg:not([class*=size-])]:size-4 group-has-[>textarea]/input-group:h-auto group-has-[>textarea]/input-group:self-start group-has-[>textarea]/input-group:pt-2',
  {
    variants: {
      align: {
        start: 'order-first pl-2.5',
        end: 'order-last pr-1.5',
      },
    },
    defaultVariants: { align: 'start' },
  },
);

/** An icon or a button before (`start`) or after (`end`) the text. */
const InputGroupAddon = ({
  className,
  align,
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof addonVariants>) => (
  <div
    data-align={align ?? 'start'}
    className={cn(addonVariants({ align }), className)}
    {...props}
  />
);

/** The field's own box, taken off: the group draws it. */
const BARE =
  'h-full min-w-0 flex-1 rounded-none bg-transparent shadow-none focus-visible:shadow-none aria-invalid:shadow-none aria-invalid:focus-visible:shadow-none';

const InputGroupInput = ({ className, ...props }: React.ComponentProps<typeof Input>) => (
  <Input className={cn(BARE, className)} {...props} />
);

const InputGroupNumber = ({ className, ...props }: React.ComponentProps<typeof Input.Number>) => (
  <Input.Number className={cn(BARE, className)} {...props} />
);

const InputGroupTextarea = ({ className, ...props }: React.ComponentProps<typeof Textarea>) => (
  <Textarea variant="ghost" className={cn('min-w-0 flex-1', className)} {...props} />
);

/**
 * An input or textarea with an icon or button inside the same box.
 * The group draws the box and the focus ring; the field inside is bare. `Number` is
 * `Input.Number`. After shadcn's InputGroup.
 */
export const InputGroup = Object.assign(InputGroupRoot, {
  Addon: InputGroupAddon,
  Input: InputGroupInput,
  Number: InputGroupNumber,
  Textarea: InputGroupTextarea,
});
