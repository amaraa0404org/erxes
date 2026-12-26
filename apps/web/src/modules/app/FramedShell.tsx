import type { Appearance } from '@erxes/core-contract/authAppearance';
import { cn, lazyNamed, LoadingBoundary, Sidebar } from 'erxes-ui';
import { type ReactNode, useRef } from 'react';
import { useNarrowScreen } from '~/modules/appearance/useAppearance';

/** The frame around a Notch or Sidebar layout, loaded only by people who chose one. */
const FrameBackdrop = lazyNamed(
  () => import('~/modules/appearance/FrameBackdrop'),
  'FrameBackdrop',
);

const ScrollMemory = lazyNamed(() => import('~/modules/navigation/ScrollMemory'), 'ScrollMemory');

type Layout = Appearance['layout'];

type Edge = Appearance['navPosition'];

/** The tabs come first (top, left) or last (bottom, right) along the frame. */
const LAYOUT_DIRECTION: Record<Layout, Record<Edge, string>> = {
  default: { start: 'flex-col', end: 'flex-col' },
  notch: { start: 'flex-col', end: 'flex-col-reverse' },
  sidebar: { start: 'flex-row', end: 'flex-row-reverse' },
};

const CARD_MARGIN: Record<Layout, Record<Edge, string>> = {
  default: { start: '', end: '' },
  notch: { start: 'mx-2 mb-2', end: 'mx-2 mt-2' },
  sidebar: { start: 'my-2 mr-2', end: 'my-2 ml-2' },
};

/** Where the bar sits: a rail down the side (sidebar layout), and on the frame's far edge. */
export interface BarPlace {
  vertical: boolean;
  atEnd: boolean;
}

/**
 * The signed-in frame the person chose (`appearance`): the bar, and the page as a card on the
 * frame's ground, clear of the edge the bar sits on. A workspace and Profile draw the same one,
 * so a layout picked in either shows in both. On a narrow screen it is always Default.
 *
 * On paper the page prints alone and runs its full length: the frame around it is hidden and
 * every box that scrolls on screen lets its content flow.
 */
export const FramedShell = ({
  appearance,
  renderBar,
  outside,
  children,
}: {
  appearance: Appearance;
  renderBar: (place: BarPlace) => ReactNode;
  /** Drawn beside the frame, such as plugins' floating widgets. */
  outside?: ReactNode;
  children: ReactNode;
}) => {
  const narrow = useNarrowScreen();
  const layout = narrow ? 'default' : appearance.layout;
  const framed = layout !== 'default';
  const atEnd = framed && appearance.navPosition === 'end';
  const page = useRef<HTMLDivElement>(null);

  return (
    <Sidebar.Provider
      data-framed={framed}
      className="group/layout relative h-svh w-full overflow-hidden print:block print:h-auto print:overflow-visible"
      sidebarKeyboardShortcut={false}
    >
      <LoadingBoundary fallback={null}>
        <ScrollMemory frame={page} />
      </LoadingBoundary>
      {framed && (
        <div className="contents print:hidden">
          <LoadingBoundary fallback={null}>
            <FrameBackdrop color={appearance.frameColor} still={!appearance.animate} />
          </LoadingBoundary>
        </div>
      )}
      <div
        className={cn(
          'relative flex min-w-0 flex-1 overflow-hidden print:block print:overflow-visible',
          LAYOUT_DIRECTION[layout][atEnd ? 'end' : 'start'],
        )}
      >
        <div className="contents print:hidden">
          {renderBar({ vertical: layout === 'sidebar', atEnd })}
        </div>
        <div
          ref={page}
          className={cn(
            'relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden print:block print:overflow-visible',
            // Framed, the app is a card on the frame's ground, clear of the edge the tabs sit on.
            framed &&
              'rounded-md bg-background shadow-sm print:m-0 print:rounded-none print:shadow-none',
            framed && CARD_MARGIN[layout][appearance.navPosition],
          )}
        >
          {children}
        </div>
      </div>
      {outside}
    </Sidebar.Provider>
  );
};
