import { IconSettings } from '@tabler/icons-react';
import { Button, buttonVariants, cn, Tooltip } from 'erxes-ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { OrgLogoIcon } from '~/modules/auth/components/Logo';
import { type CoreTabSide, CoreTabSideContext, useCoreTabVertical } from './coreTabSide';
import { FRAMED_SURFACE } from './coreTabStyles';
import { CoreTabTooltip } from './CoreTabTooltip';

/** Away from the edge the bar sits on: a top bar opens down, a right rail opens left. */
const sideOf = (vertical: boolean, atEnd: boolean): CoreTabSide => {
  if (vertical) return atEnd ? 'left' : 'right';

  return atEnd ? 'top' : 'bottom';
};

/**
 * The top bar's frame, a bar or (sidebar layout) a rail of icons: the workspace's (`CoreTab`)
 * and Profile's draw the same one, so moving between them keeps the page still.
 */
export const CoreTabBar = ({
  vertical = false,
  atEnd = false,
  children,
}: {
  vertical?: boolean;
  atEnd?: boolean;
  children: ReactNode;
}) => {
  const Bar = vertical ? 'nav' : 'header';

  return (
    <CoreTabSideContext.Provider value={sideOf(vertical, atEnd)}>
      <Tooltip.Provider delay={300}>
        <Bar
          className={cn(
            'relative flex shrink-0 items-center',
            vertical
              ? 'w-13 flex-col gap-1.5 px-1.5 py-2.5'
              : 'h-12 gap-1 border-b border-border/80 bg-sidebar/95 px-2.5 backdrop-blur-sm sm:gap-2 sm:px-3',
            // A frame draws the ground; on a dark frame the icons turn light.
            'group-data-[framed=true]/layout:border-b-0 group-data-[framed=true]/layout:bg-transparent group-data-[framed=true]/layout:backdrop-blur-none dark:group-data-[framed=true]/layout:text-primary-foreground',
          )}
        >
          {children}
        </Bar>
      </Tooltip.Provider>
    </CoreTabSideContext.Provider>
  );
};

/** The bar's end: search, assistant, notifications and the person, pushed to the far edge. */
export const CoreTabActions = ({ children }: { children: ReactNode }) => (
  <div
    className={cn(
      'flex shrink-0 items-center gap-1 sm:gap-1.5',
      useCoreTabVertical() ? 'mt-auto flex-col' : 'ml-auto',
    )}
  >
    {children}
  </div>
);

/** A hairline between zones of the bar, across the bar's direction. */
export const CoreTabDivider = () => {
  const vertical = useCoreTabVertical();

  return (
    <span
      aria-hidden
      className={cn(
        'shrink-0 bg-border/80 group-data-[framed=true]/layout:bg-current/20',
        vertical ? 'my-0.5 h-px w-5' : 'mx-0.5 hidden h-5 w-px sm:block',
      )}
    />
  );
};

/**
 * The slash between the mark and what it holds (`erxes / Tuul`), as a path reads. Drawn, not
 * typed: a faint stroke, so it never counts as text to read or to contrast-check.
 */
export const CoreTabSlash = () => {
  const vertical = useCoreTabVertical();

  return vertical ? null : (
    <svg
      aria-hidden
      viewBox="0 0 8 20"
      className="hidden h-5 w-2 shrink-0 text-muted-foreground/35 select-none group-data-[framed=true]/layout:text-current/35 sm:block"
    >
      <path d="M6.5 2 1.5 18" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
};

/**
 * Two controls joined into one pill (the workspace and its settings; the person and their
 * menu), split by `CoreTabCapsuleDivider`. A rail stacks them.
 */
export const CoreTabCapsule = ({
  label,
  className,
  children,
}: {
  /** What the pair is, read as a group. */
  label?: string;
  className?: string;
  children: ReactNode;
}) => {
  const vertical = useCoreTabVertical();

  return (
    <div
      role={label ? 'group' : undefined}
      aria-label={label}
      className={cn(
        'flex shrink-0 items-center overflow-hidden rounded-lg border border-border/75 bg-background/80 shadow-xs',
        FRAMED_SURFACE,
        vertical ? 'w-9 flex-col' : 'inline-flex h-8 min-w-0',
        className,
      )}
    >
      {children}
    </div>
  );
};

/** The hairline between a capsule's two halves. */
export const CoreTabCapsuleDivider = () => (
  <span
    aria-hidden
    className={cn('shrink-0 bg-border/70', useCoreTabVertical() ? 'h-px w-5' : 'h-4 w-px')}
  />
);

/** The erxes mark at the bar's start, opening `to`. */
export const CoreTabBrand = ({ label, to }: { label: string; to: string }) => (
  <CoreTabTooltip label={label}>
    <Link
      to={to}
      aria-label={label}
      className={cn(
        buttonVariants({ size: 'icon-lg', variant: 'nav' }),
        'relative shrink-0 [&>svg]:size-4!',
      )}
    >
      <OrgLogoIcon className="text-primary-text" />
    </Link>
  </CoreTabTooltip>
);

/** The organisation's settings at the bar's end, when it is the only one (no linked ones). */
export const CoreTabSettingsButton = ({
  label,
  active,
  onClick,
}: {
  label: string;
  /** Its page is the one open. */
  active: boolean;
  onClick: () => void;
}) => (
  <CoreTabTooltip label={label}>
    <Button
      type="button"
      size="icon-lg"
      variant="nav"
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      className="relative shrink-0"
      onClick={onClick}
    >
      <IconSettings className="size-4" />
    </Button>
  </CoreTabTooltip>
);
