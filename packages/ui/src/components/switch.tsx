import { Switch as SwitchPrimitives } from '@base-ui/react/switch';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn, hiddenInputInFlow } from 'erxes-ui/lib/utils';

const switchVariants = cva(
  'peer inline-flex shrink-0 cursor-pointer items-center rounded-full border-transparent group/switch transition-colors duration-200 focus-visible:outline-hidden focus-visible:shadow-focus data-disabled:cursor-not-allowed data-disabled:opacity-50 data-checked:bg-primary data-unchecked:bg-scroll',
  {
    variants: {
      size: {
        default: 'h-6 w-10 p-1',
        sm: 'h-4 w-7 p-0.5',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
);

const switchThumbVariants = cva(
  // Pressed, the thumb stretches towards the other side.
  'pointer-events-none block rounded-full bg-background dark:bg-foreground shadow-sm transition-all duration-200 ease-spring motion-reduce:transition-none data-unchecked:translate-x-0',
  {
    variants: {
      size: {
        default:
          'size-4 group-active/switch:w-5 data-checked:translate-x-4 group-active/switch:data-checked:translate-x-3',
        sm: 'size-3 group-active/switch:w-3.5 data-checked:translate-x-3 group-active/switch:data-checked:translate-x-2.5',
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
);

/** An on/off toggle for a setting that applies as soon as it flips. */
export const Switch = ({
  className,
  size,
  ...props
}: SwitchPrimitives.Root.Props & VariantProps<typeof switchVariants>) => (
  <SwitchPrimitives.Root
    className={cn(switchVariants({ size }), hiddenInputInFlow, className)}
    {...props}
  >
    <SwitchPrimitives.Thumb className={switchThumbVariants({ size })} />
  </SwitchPrimitives.Root>
);
