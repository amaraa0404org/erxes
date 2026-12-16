import { IconSettings } from '@tabler/icons-react';
import { Button, buttonVariants, cn, Tooltip } from 'erxes-ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { OrgLogoIcon } from '~/modules/auth/components/Logo';
import { type CoreTabSide, CoreTabSideContext, useCoreTabVertical } from './coreTabSide';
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
            'relative flex shrink-0 items-center gap-1',
            vertical ? 'w-12 flex-col px-1.5 py-2' : 'h-12 border-b bg-sidebar px-2',
            // A frame draws the ground; on a dark frame the icons turn light.
            'group-data-[framed=true]/layout:border-b-0 group-data-[framed=true]/layout:bg-transparent dark:group-data-[framed=true]/layout:text-primary-foreground',
          )}
        >
          {children}
        </Bar>
      </Tooltip.Provider>
    </CoreTabSideContext.Provider>
  );
};

/** The bar's end: search, assistant, notifications, settings and the person. */
export const CoreTabActions = ({ children }: { children: ReactNode }) => (
  <div className={cn('flex shrink-0 items-center gap-0.5', useCoreTabVertical() && 'flex-col')}>
    {children}
  </div>
);

/** A thin rule between groups of the bar's buttons, across the bar's direction. */
export const CoreTabDivider = () => {
  const vertical = useCoreTabVertical();

  return (
    <span
      aria-hidden
      className={cn('shrink-0 bg-border/60', vertical ? 'my-0.5 h-px w-4' : 'mx-0.5 h-4 w-px')}
    />
  );
};

/** The mark at the bar's start, opening `to`. */
export const CoreTabBrand = ({ label, to }: { label: string; to: string }) => (
  <CoreTabTooltip label={label}>
    <Link
      to={to}
      aria-label={label}
      className={cn(buttonVariants({ size: 'icon', variant: 'nav' }), 'relative shrink-0')}
    >
      <span className="flex size-6 items-center justify-center rounded-md border border-border/60 bg-background shadow-xs [&>svg]:size-4!">
        <OrgLogoIcon className="text-primary-text" />
      </span>
    </Link>
  </CoreTabTooltip>
);

/**
 * A gear: the organisation's settings at the bar's end alone; with linked organisations, the
 * workspace's beside its switcher and the person's own (Profile) at the end.
 */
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
      size="icon"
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
