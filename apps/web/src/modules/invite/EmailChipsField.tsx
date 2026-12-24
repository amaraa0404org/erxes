import { IconX } from '@tabler/icons-react';
import { Badge, Input, TextOverflowTooltip } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { EmailChips } from './useEmailChips';

/** Several emails in one field: each becomes a chip when it is typed out or pasted. */
export const EmailChipsField = ({ chips, label }: { chips: EmailChips; label: string }) => {
  const { t } = useTranslation('common', { keyPrefix: 'invite' });
  const errorId = useId();

  return (
    <div className="flex flex-col gap-2">
      <Input
        inputMode="email"
        autoComplete="off"
        aria-label={label}
        placeholder={t('placeholder')}
        value={chips.text}
        onChange={chips.onChange}
        onKeyDown={chips.onKeyDown}
        onPaste={chips.onPaste}
        aria-invalid={Boolean(chips.error)}
        aria-describedby={chips.error ? errorId : undefined}
      />
      {chips.error && (
        <p id={errorId} className="text-xs text-destructive-text">
          {chips.error}
        </p>
      )}
      {chips.emails.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {chips.emails.map((email) => (
            <li key={email} className="max-w-full">
              <Badge variant="secondary">
                <TextOverflowTooltip value={email} />
                <button
                  type="button"
                  onClick={() => chips.remove([email])}
                  aria-label={t('remove', { email })}
                  className="shrink-0 rounded-sm p-0.5 hover:bg-secondary-foreground/20"
                >
                  <IconX className="size-3" />
                </button>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
