/** How often a core with work goes on: Cloudflare stops one nothing has called for a while. */
export const TICK_MS = 30_000;

/** How long after its last tick a core that still has work counts as replaced: one may be missed. */
const REPLACED_MS = 2.5 * TICK_MS;

/**
 * Cloudflare may start another copy of a core, after a deploy or on another machine, and leave the
 * old one running while it has something open. Alarms, calls and live updates reach only the new
 * one: without its next tick the old one ends its streams, which browsers open there, or, as the
 * background core, its work.
 */
export const tickWatch = () => {
  let timer: NodeJS.Timeout | undefined;

  const stop = () => clearTimeout(timer);

  return {
    /** Runs `end` when no other tick comes in time. */
    waitFor: (end: () => void) => {
      stop();
      timer = setTimeout(end, REPLACED_MS);
    },
    stop,
  };
};
