/** Held, in every tab's sight, by the erxes tab the person is in. */
const FRONT = 'erxes-front-tab';

/** Whether the person is in this tab now: visible, in the window that has the focus. */
export const isInFront = () => document.visibilityState === 'visible' && document.hasFocus();

const locks = () => ('locks' in navigator ? navigator.locks : null);

/** Tells the other tabs whenever the person is in this one, until the returned function runs. */
export const announceFront = () => {
  const stopped = new AbortController();
  let release: (() => void) | null = null;

  const update = () => {
    if (!isInFront() || stopped.signal.aborted) {
      release?.();
      release = null;

      return;
    }

    if (release) return;

    // Shared, so a tab the person has just left can't hold up the one they went to.
    void locks()?.request(
      FRONT,
      { mode: 'shared' },
      () =>
        new Promise<void>((resolve) => {
          release?.();
          release = resolve;
          update();
        }),
    );
  };

  const options = { signal: stopped.signal };

  window.addEventListener('focus', update, options);
  window.addEventListener('blur', update, options);
  document.addEventListener('visibilitychange', update, options);
  update();

  return () => {
    stopped.abort();
    update();
  };
};

/** Whether the person is in another erxes tab: that one tells them what this one would. */
export const isAnotherInFront = async () => {
  if (isInFront()) return false;

  const held = (await locks()?.query())?.held ?? [];

  return held.some(({ name }) => name === FRONT);
};
