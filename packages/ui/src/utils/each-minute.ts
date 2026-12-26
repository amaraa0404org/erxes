/** Subscribes to the clock, for `useSyncExternalStore`: what a component reads from it stays current. */
export const eachMinute = (changed: () => void) => {
  const timer = setInterval(changed, 60_000);

  return () => clearInterval(timer);
};
