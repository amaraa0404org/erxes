import { cn } from 'erxes-ui';
import { useAuthWords } from './useAuthWords';

const STEPS = [1, 2] as const;

/** How far a new person is: their name, then their first workspace. */
export const SignUpProgress = ({ step }: { step: (typeof STEPS)[number] }) => {
  const { t } = useAuthWords();

  return (
    <div className="relative grid grid-cols-2 gap-2">
      <progress
        className="sr-only"
        aria-label={t('step-of', 'Step {{step}} of {{count}}', { step, count: STEPS.length })}
        max={STEPS.length}
        value={step}
      />
      {STEPS.map((one) => (
        <span
          key={one}
          className={cn('h-1.5 rounded-full', one <= step ? 'bg-primary' : 'bg-border')}
        />
      ))}
    </div>
  );
};
