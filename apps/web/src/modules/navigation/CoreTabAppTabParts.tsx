import type { DraggableSyntheticListeners } from '@dnd-kit/core';
import {
  IconArrowBarToDown,
  IconArrowBarToRight,
  IconGripVertical,
  IconX,
} from '@tabler/icons-react';
import { cn, ContextMenu } from 'erxes-ui';
import type { ComponentProps, KeyboardEvent, MouseEvent, RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { NavApp } from './apps';
import { useCoreTabVertical } from './coreTabSide';

/** What every tab is: as tall as the bar's other controls, dragged half see-through. */
const TAB =
  'group/tab flex shrink-0 cursor-default items-center gap-1.5 rounded-lg border text-sm font-medium transition outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50';

/** A rail's tab: a square, its label in a tooltip. A bar's: its label truncated past 12rem. */
const RAIL_TAB = 'size-8 justify-center';

const BAR_TAB = 'h-8 max-w-48 min-w-26 pr-1.5 pl-2.5';

/** The open tab: lifted onto the page's colour, underlined in primary. */
const ACTIVE_TAB =
  'relative border-border/80 bg-background text-foreground shadow-xs after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary';

/** The others: quiet until hovered; on a frame's ground, the bar's own colour for contrast. */
const IDLE_TAB =
  'border-transparent text-muted-foreground hover:bg-accent/70 hover:text-foreground group-data-[framed=true]/layout:text-current/85 group-data-[framed=true]/layout:hover:bg-background/60';

/**
 * The element a tab draws on, which the context menu's trigger renders: a plain one, as the
 * bar's tabs have their own height and accent, which erxes-ui's TabButton variants don't draw.
 */
export const TabSurface = ({
  active,
  dragging,
  className,
  ...props
}: ComponentProps<'div'> & { active: boolean; dragging: boolean }) => {
  const vertical = useCoreTabVertical();

  return (
    <div
      {...props}
      className={cn(
        TAB,
        vertical ? RAIL_TAB : BAR_TAB,
        active ? ACTIVE_TAB : IDLE_TAB,
        dragging && 'z-10 opacity-60',
        className,
      )}
    />
  );
};

/** The app's icon; on hover it turns into a grip, as tabs can be dragged. */
export const TabIcon = ({
  icon: Icon,
  active,
  dragging,
}: {
  icon: NavApp['icon'];
  active: boolean;
  dragging: boolean;
}) => (
  <span className="relative size-4 shrink-0">
    <Icon
      className={cn(
        'size-4 text-muted-foreground transition-opacity group-hover/tab:opacity-0',
        active && 'text-primary-text',
        dragging && 'opacity-0',
      )}
    />
    <IconGripVertical
      aria-hidden
      className={cn(
        'absolute inset-0 size-4 text-muted-foreground opacity-0 transition-opacity group-hover/tab:opacity-100',
        dragging && 'opacity-100',
      )}
    />
  </span>
);

/**
 * ×, shown on the active tab and on hover; it never starts a drag. Pointer only, so it is
 * not a control nested in role="tab": Delete and the context menu close the focused tab.
 */
export const TabCloseButton = ({
  label,
  active,
  onClose,
}: {
  label: string;
  active: boolean;
  onClose: () => void;
}) => (
  <span
    aria-hidden
    title={label}
    className={cn(
      'inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground opacity-0 transition hover:bg-accent hover:text-foreground group-focus-within/tab:opacity-100 group-hover/tab:opacity-100',
      active && 'opacity-100',
    )}
    onClick={(event) => {
      event.stopPropagation();
      onClose();
    }}
    onPointerDown={(event) => event.stopPropagation()}
  >
    <IconX className="size-3" />
  </span>
);

export interface TabMenuActions {
  canCloseOthers: boolean;
  canCloseToRight: boolean;
  onCloseOthers: () => void;
  onCloseToRight: () => void;
}

/** Right click: close this tab, the others, or those after it (to its right, or below in a rail). */
export const TabMenu = ({
  closeLabel,
  onClose,
  canCloseOthers,
  canCloseToRight,
  onCloseOthers,
  onCloseToRight,
}: TabMenuActions & { closeLabel: string; onClose: () => void }) => {
  const { t } = useTranslation('common', { keyPrefix: 'navigation' });
  const vertical = useCoreTabVertical();

  return (
    <ContextMenu.Content>
      <ContextMenu.Item onClick={onClose}>
        <IconX />
        {closeLabel}
      </ContextMenu.Item>
      <ContextMenu.Item disabled={!canCloseOthers} onClick={onCloseOthers}>
        <IconX />
        {t('close-other-tabs', 'Close other tabs')}
      </ContextMenu.Item>
      <ContextMenu.Item disabled={!canCloseToRight} onClick={onCloseToRight}>
        {vertical ? <IconArrowBarToDown /> : <IconArrowBarToRight />}
        {vertical
          ? t('close-tabs-below', 'Close tabs below')
          : t('close-tabs-to-right', 'Close tabs to the right')}
      </ContextMenu.Item>
    </ContextMenu.Content>
  );
};

/** Enter or Space opens the tab, Delete closes it (the keyboard's ×, as in the ARIA tabs pattern). */
export const handleTabKey = (
  event: KeyboardEvent<HTMLDivElement>,
  actions: {
    onSelect: () => void;
    onClose: () => void;
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  },
) => {
  if (event.target !== event.currentTarget) return;

  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    actions.onSelect();
  } else if (event.key === 'Delete') {
    event.preventDefault();
    actions.onClose();
  } else actions.onKeyDown(event);
};

/** Middle click closes the tab, like a browser tab, without taking focus first. */
export const middleClickToClose = (
  listeners: DraggableSyntheticListeners,
  onClose: () => void,
) => ({
  onMouseDown: (event: MouseEvent<HTMLDivElement>) => {
    if (event.button === 1) {
      event.preventDefault();

      return;
    }

    listeners?.onMouseDown?.(event);
  },
  onAuxClick: (event: MouseEvent<HTMLDivElement>) => {
    if (event.button === 1) {
      event.preventDefault();
      onClose();
    }
  },
});

/** Arrow keys along the bar move between tabs, Home/End jump to the ends. */
export const focusTabByKey = (
  list: RefObject<HTMLDivElement | null>,
  event: KeyboardEvent<HTMLDivElement>,
  { index, count, vertical }: { index: number; count: number; vertical: boolean },
) => {
  const targets: Record<string, number> = {
    [vertical ? 'ArrowUp' : 'ArrowLeft']: index - 1,
    [vertical ? 'ArrowDown' : 'ArrowRight']: index + 1,
    Home: 0,
    End: count - 1,
  };

  const next = targets[event.key];

  if (next === undefined || next < 0 || next >= count) return;

  event.preventDefault();
  list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
};
