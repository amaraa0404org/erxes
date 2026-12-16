/** Where the floating assistant panel sits: over the page's right edge, full screen on a phone. */
export const ASSISTANT_PANEL_CLASS =
  'absolute top-12 right-2 bottom-2 z-30 rounded-xl border shadow-xl max-md:fixed max-md:inset-0 max-md:z-50 max-md:w-full max-md:rounded-none max-md:border-0';

/** Gives focus back to the top bar's assistant button once the panel closes. */
export const focusAssistantToggle = () => {
  const toggle = document.querySelector('[aria-controls="assistant-panel"]');

  if (toggle instanceof HTMLElement) toggle.focus();
};
