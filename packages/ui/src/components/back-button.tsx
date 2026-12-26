import { IconArrowLeft } from '@tabler/icons-react';
import type { ComponentProps, MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { Button, buttonVariants } from './button';
import { IconTip } from './icon-tip';

interface BackButtonProps extends Pick<ComponentProps<typeof IconTip>, 'side'> {
  /** Where it goes; without one there is nothing to go back to, and it stays, dimmed. */
  href?: string;
  /** Goes there itself, on a plain click: a step back in the tab's history. */
  onGo?: () => void;
  /** The name of where it goes, when that isn't simply the page before. */
  place?: string;
  /** No room for the place's name beside the arrow: only its tooltip has it. */
  compact?: boolean;
}

const isPlainClick = (event: MouseEvent) =>
  event.button === 0 && !(event.metaKey || event.altKey || event.ctrlKey || event.shiftKey);

/**
 * The one way back: an arrow, first at the left of a top bar.
 * It stays in the same place on every page. With a `place` it names it, from `sm` up. It is a
 * link, so whatever asks about unsaved work when a link leaves the page asks here too.
 */
export const BackButton = ({ side, href, onGo, place, compact = false }: BackButtonProps) => {
  const { t } = useTranslation('ui', { keyPrefix: 'back' });
  const label = place ? t('to', 'Back to {{place}}', { place }) : t('back', 'Back');

  if (href === undefined) {
    return (
      <IconTip label={label} side={side}>
        <Button
          type="button"
          variant="nav"
          size="icon-lg"
          aria-label={label}
          // Keeps the keyboard's place in the bar when it arrives on the first page.
          focusableWhenDisabled
          disabled
          className="shrink-0 data-disabled:cursor-default data-disabled:opacity-40 data-disabled:hover:bg-transparent"
        >
          <IconArrowLeft />
        </Button>
      </IconTip>
    );
  }

  return (
    <IconTip label={label} side={side}>
      <a
        href={href}
        aria-label={label}
        className={cn(
          buttonVariants({ variant: 'nav', size: 'icon-lg' }),
          'shrink-0',
          place && 'bg-primary/10 text-primary-text hover:bg-primary/15',
          place && !compact && 'sm:w-auto sm:px-2.5',
        )}
        onClick={(event) => {
          if (!onGo || !isPlainClick(event)) return;

          event.preventDefault();
          onGo();
        }}
      >
        <IconArrowLeft />
        {place && !compact && <span className="hidden max-w-40 truncate sm:inline">{place}</span>}
      </a>
    </IconTip>
  );
};
