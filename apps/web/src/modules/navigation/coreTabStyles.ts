import { cn } from 'erxes-ui';

/**
 * The top bar's own controls, drawn on plain elements: the capsules' halves, the search field
 * and the assistant's pill have no erxes-ui variant, and a screen restyles none. They keep
 * Button's focus ring, motion and icon size, and the bar's one geometry: 32px, `rounded-lg`.
 * An icon alone in the bar is erxes-ui's `Button size="icon-lg" variant="nav"`, the same box.
 */
const CONTROL =
  'inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap text-sm font-medium transition outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring/70 focus-visible:outline-solid disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0';

/**
 * Button's `nav` tone, with the current page one step stronger: one tint, and at most one item
 * in the bar carries it.
 */
const NAV_TONE =
  'hover:bg-accent-foreground/10 data-popup-open:bg-primary/10 data-popup-open:text-primary-text aria-[current=page]:bg-primary/15 aria-[current=page]:text-primary-text aria-[current=page]:hover:bg-primary/20';

/**
 * On a frame's ground (Notch and Sidebar layouts) a surface turns to frosted glass: the page's
 * own colour at 70%, blurred. It lightens a light frame and darkens a dark one, so text on it
 * keeps its contrast over solid colours, the aurora, snow and petals alike.
 */
export const FRAMED_SURFACE =
  'group-data-[framed=true]/layout:border-foreground/10 group-data-[framed=true]/layout:bg-background/70 group-data-[framed=true]/layout:backdrop-blur-sm';

/**
 * A half of a capsule: square, flush with its neighbour, its focus ring drawn inside so the
 * capsule's rounded clip never cuts it. A rail stacks the halves, 32px each.
 */
export const capsuleSegment = (vertical: boolean) =>
  cn(
    CONTROL,
    NAV_TONE,
    'gap-2 rounded-none focus-visible:-outline-offset-2',
    vertical ? 'h-8 w-full' : 'h-full',
  );

/** A control standing alone in the bar, 32px high: square, or wider with a label. */
export const barControl = (className?: string) =>
  cn(CONTROL, NAV_TONE, 'relative h-8 min-w-8 gap-1.5 rounded-lg', className);
