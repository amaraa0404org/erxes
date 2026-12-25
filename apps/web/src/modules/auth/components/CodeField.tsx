import { OtpInput } from 'erxes-ui';
import { useId } from 'react';

/** A one-time code of 6 digits, a box each; `onComplete` gets it as the last one lands. */
export const CodeField = ({
  label,
  labelled = false,
  value,
  onChange,
  onComplete,
  error,
}: {
  label: string;
  /** Shows the label over the boxes, on a form that asks for more than the code. */
  labelled?: boolean;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  error?: string | false;
}) => {
  const messageId = useId();

  return (
    <div className="grid gap-2">
      {labelled && (
        <span aria-hidden className="text-sm leading-none font-medium">
          {label}
        </span>
      )}
      <OtpInput
        label={label}
        value={value}
        onValueChange={onChange}
        onValueComplete={onComplete}
        invalid={error !== undefined && error !== false}
        aria-describedby={error ? messageId : undefined}
      />
      {error && (
        <p id={messageId} role="alert" className="text-xs text-destructive-text">
          {error}
        </p>
      )}
    </div>
  );
};
