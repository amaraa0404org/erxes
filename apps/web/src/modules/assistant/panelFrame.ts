const PLACE =
  'absolute top-12 right-2 bottom-2 z-30 rounded-xl border shadow-xl xl:relative xl:inset-auto xl:my-2 xl:mr-2 xl:max-w-1/2 xl:shadow-sm';

/**
 * Where the assistant's and chat's panels sit: beside the page, so they never cover its buttons; over
 * its right edge where there is no room for both; and full screen on a phone.
 */
export const FLOATING_PANEL_CLASS = `${PLACE} max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-full max-md:rounded-none max-md:border-0`;

/** The same place while the panel loads. */
export const FLOATING_PANEL_LOADING_CLASS = `${PLACE} flex w-md shrink-0 items-center justify-center bg-background max-md:hidden`;

/** Gives focus back to the top bar's assistant button once the panel closes. */
export const focusAssistantToggle = () => {
  const toggle = document.querySelector('[aria-controls="assistant-panel"]');

  if (toggle instanceof HTMLElement) toggle.focus();
};
