import { useCallback } from 'react';
import { loadOnce } from 'erxes-ui/utils/lazy-named';

const animations = loadOnce(async () => (await import('@formkit/auto-animate')).default);

/**
 * A `ref` for an element whose children move and fade as they come, go or change places. The
 * code loads once the element is on the page: until then, children change at once.
 */
export const useAutoAnimate = (duration?: number) =>
  useCallback(
    (element: HTMLElement | null) => {
      if (!element) return undefined;

      let stop: (() => void) | undefined;
      let isGone = false;

      const start = async () => {
        const autoAnimate = await animations.read();

        if (!isGone)
          stop = autoAnimate(element, duration === undefined ? {} : { duration }).destroy;
      };

      // Only the movement is missing without it.
      start().catch(() => undefined);

      return () => {
        isGone = true;
        stop?.();
      };
    },
    [duration],
  );
