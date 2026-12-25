import { Field } from '@base-ui/react/field';
import { OTPField } from '@base-ui/react/otp-field';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';

export type OtpInputProps = Pick<
  OTPField.Root.Props,
  'id' | 'value' | 'onValueChange' | 'onValueComplete' | 'disabled' | 'aria-describedby'
> & {
  /** Names the field to a screen reader, such as "Code from your email". */
  label: string;
  /** How many digits; 6 unless given. */
  length?: number;
  /** The code was wrong: the boxes turn red and shake once. */
  invalid?: boolean;
  className?: string;
};

/**
 * A one-time code, a box per digit. Paste, a phone's autofill and the arrow keys work across the
 * boxes; `onValueComplete` gets the code as its last digit lands.
 */
export const OtpInput = ({
  label,
  length = 6,
  invalid = false,
  className,
  ...props
}: OtpInputProps) => {
  const { t } = useTranslation('ui', { keyPrefix: 'otp' });

  return (
    <Field.Root invalid={invalid} className={className}>
      <Field.Label className="sr-only">{label}</Field.Label>
      <OTPField.Root
        length={length}
        className={cn(
          'grid auto-cols-fr grid-flow-col gap-2',
          invalid && 'animate-shake motion-reduce:animate-none',
        )}
        {...props}
      >
        {Array.from({ length }, (_, index) => (
          <OTPField.Input
            key={index}
            aria-label={t('digit', 'Digit {{number}} of {{length}}', { number: index + 1, length })}
            className="h-13 w-full min-w-0 rounded-lg bg-background text-center text-xl font-semibold text-foreground tabular-nums shadow-xs outline-hidden transition duration-150 ease-out-quad focus:shadow-focus data-disabled:opacity-50 aria-invalid:shadow-destructive aria-invalid:focus:shadow-focus-destructive"
          />
        ))}
      </OTPField.Root>
    </Field.Root>
  );
};
