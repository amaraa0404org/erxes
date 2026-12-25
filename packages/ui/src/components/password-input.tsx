import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { type ComponentProps, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { Button } from './button';
import { InputGroup } from './input-group';

/** A shown password hides itself again after this long. */
const SHOWN_MS = 10_000;

/** A password with a button that shows it for 10 seconds. */
export const PasswordInput = ({ size, ...props }: ComponentProps<typeof InputGroup.Input>) => {
  const { t } = useTranslation('ui', { keyPrefix: 'password' });
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!shown) return undefined;

    const timer = setTimeout(() => setShown(false), SHOWN_MS);

    return () => clearTimeout(timer);
  }, [shown]);

  return (
    <InputGroup size={size}>
      <InputGroup.Input {...props} size={size} type={shown ? 'text' : 'password'} />
      <InputGroup.Addon align="end">
        <Button
          variant="ghost"
          size="icon"
          tone="muted"
          onClick={() => setShown((value) => !value)}
          aria-label={shown ? t('hide', 'Hide password') : t('show', 'Show password')}
          className={cn(size === 'xl' ? 'size-8' : 'size-6')}
        >
          {shown ? <IconEyeOff /> : <IconEye />}
        </Button>
      </InputGroup.Addon>
    </InputGroup>
  );
};

const STEPS = 4;

/** How hard a password is to guess, 0 to 4: its length first, then how many kinds of character. */
export const passwordStrength = (password: string) => {
  if (!password) return 0;

  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^\da-z]/i].filter((kind) => kind.test(password)).length;
  const lengths = [8, 12, 16].filter((length) => password.length >= length).length;

  // Eight of one character is long and still guessed at once.
  if (new Set(password).size < 5 || lengths === 0) return 1;

  return Math.min(STEPS, Math.max(1, lengths + kinds - 1));
};

const TONES = ['bg-border', 'bg-destructive', 'bg-warning', 'bg-success', 'bg-success'];

/** Four bars that fill as the password gets harder to guess. */
export const PasswordStrength = ({ password }: { password: string }) => {
  const { t } = useTranslation('ui', { keyPrefix: 'password' });
  const strength = passwordStrength(password);

  const names = [
    t('none', 'No password yet'),
    t('weak', 'Weak'),
    t('fair', 'Fair'),
    t('good', 'Good'),
    t('strong', 'Strong'),
  ];

  return (
    <div className="relative grid grid-cols-4 gap-1.5">
      <meter
        className="sr-only"
        aria-label={t('strength', 'Password strength')}
        aria-valuetext={names[strength]}
        max={STEPS}
        value={strength}
      />
      {Array.from({ length: STEPS }, (_, index) => (
        <span
          key={index}
          className={cn(
            'h-1 rounded-full transition-colors duration-300',
            index < strength ? TONES[strength] : 'bg-border',
          )}
        />
      ))}
    </div>
  );
};
