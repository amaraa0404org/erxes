import { Radio } from '@base-ui/react/radio';
import { RadioGroup as RadioGroupPrimitive } from '@base-ui/react/radio-group';
import { IconStarFilled } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { focusOutline } from '../lib/surfaces';
import { cn, hiddenInputInFlow } from '../lib/utils';

const STARS = [1, 2, 3, 4, 5];

const SIZES = { sm: 'size-4', lg: 'size-8' };

interface RatingProps {
  /** 1 to 5; 0 or null before one is picked. An average fills its last star in part. */
  value: number | null;
  /** Makes it a field: pressing a star, or the arrow keys, picks one. */
  onValueChange?: (stars: number) => void;
  size?: keyof typeof SIZES;
  disabled?: boolean;
  className?: string;
}

/** A star, filled from the left as far as `filled` says, 0 to 1. */
const Star = ({ filled, size }: { filled: number; size: keyof typeof SIZES }) => (
  <span className={cn('relative block', SIZES[size])}>
    <IconStarFilled className="size-full text-muted-foreground/25" />
    <span
      style={{ '--filled': `${Math.min(1, Math.max(0, filled)) * 100}%` }}
      className="absolute inset-y-0 left-0 w-(--filled) overflow-hidden"
    >
      <IconStarFilled className={cn('text-warning-soft', SIZES[size])} />
    </span>
  </span>
);

/** One to five stars: shown, or picked when `onValueChange` is there. */
export const Rating = ({
  value,
  onValueChange,
  size = onValueChange ? 'lg' : 'sm',
  disabled,
  className,
}: RatingProps) => {
  const { t } = useTranslation('ui', { keyPrefix: 'rating' });
  const stars = value ?? 0;

  if (!onValueChange) {
    return (
      <span className={cn('inline-block', className)}>
        <span className="sr-only">{t('stars', '{{stars}} out of 5 stars', { stars })}</span>
        <span aria-hidden className="flex gap-0.5">
          {STARS.map((star) => (
            <Star key={star} filled={stars - star + 1} size={size} />
          ))}
        </span>
      </span>
    );
  }

  return (
    <RadioGroupPrimitive
      aria-label={t('label', 'Stars')}
      value={stars}
      onValueChange={onValueChange}
      disabled={disabled}
      className={cn('inline-flex', className)}
    >
      {STARS.map((star) => (
        <Radio.Root
          key={star}
          value={star}
          aria-label={t('stars', '{{stars}} out of 5 stars', { stars: star })}
          className={cn(
            focusOutline,
            'relative cursor-pointer rounded-md p-1 transition-transform duration-150 not-data-disabled:hover:scale-110 data-disabled:cursor-not-allowed data-disabled:opacity-50 motion-reduce:transition-none',
            hiddenInputInFlow,
          )}
        >
          <Star filled={stars - star + 1} size={size} />
        </Radio.Root>
      ))}
    </RadioGroupPrimitive>
  );
};
