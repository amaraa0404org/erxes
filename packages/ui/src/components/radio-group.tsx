import { Radio } from '@base-ui/react/radio';
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group';
import { focusOutline } from 'erxes-ui/lib/surfaces';
import { cn, hiddenInputInFlow } from 'erxes-ui/lib/utils';

export type RadioGroupProps<Value = string> = RadioGroupPrimitive.Props<Value>;

const RadioGroupRoot = <Value = string,>({ className, ...props }: RadioGroupProps<Value>) => (
  <RadioGroupPrimitive className={cn('grid gap-3', className)} {...props} />
);

const RadioGroupItem = <Value = string,>({ className, ...props }: Radio.Root.Props<Value>) => (
  <Radio.Root
    className={cn(
      focusOutline,
      'inline-flex items-center justify-center aspect-square size-4 rounded-full border border-scroll bg-background transition-colors duration-150 not-data-disabled:hover:border-primary data-disabled:cursor-not-allowed data-disabled:opacity-50 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground',
      hiddenInputInFlow,
      className,
    )}
    {...props}
  >
    <Radio.Indicator className="flex animate-tick items-center justify-center text-current motion-reduce:animate-none">
      <svg
        width="6"
        height="6"
        viewBox="0 0 6 6"
        fill="currentcolor"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle cx="3" cy="3" r="3" />
      </svg>
    </Radio.Indicator>
  </Radio.Root>
);

/** A set of radio buttons where one value is picked. */
export const RadioGroup = Object.assign(RadioGroupRoot, {
  Item: RadioGroupItem,
});
