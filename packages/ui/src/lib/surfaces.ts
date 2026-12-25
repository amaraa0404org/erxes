/**
 * What floats over the page: a menu, popover, picker or tooltip. It grows out of the side of its
 * anchor and fades, both ways.
 */
export const popupMotion =
  'origin-(--transform-origin) duration-150 ease-out-quint data-open:animate-in data-closed:animate-out data-closed:animation-forwards data-open:fade-in-0 data-closed:fade-out-0 data-open:zoom-in-95 data-closed:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 motion-reduce:animate-none';

/** The dimmed page behind a dialog. */
export const backdropMotion =
  'fixed inset-0 z-50 bg-black/50 backdrop-blur-xs duration-200 ease-out data-open:animate-in data-closed:animate-out data-closed:animation-forwards data-open:fade-in-0 data-closed:fade-out-0 motion-reduce:animate-none';

/** A dialog's panel: it rises a little as it settles, and drops back when it closes. */
export const dialogMotion =
  'duration-200 ease-out-quint data-open:animate-in data-closed:animate-out data-closed:animation-forwards data-open:fade-in-0 data-closed:fade-out-0 data-open:zoom-in-95 data-closed:zoom-out-95 data-open:slide-in-from-bottom-2 motion-reduce:animate-none';

/** The one keyboard focus mark for a control that has no box of its own to light up. */
export const focusOutline =
  'outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring/70';
