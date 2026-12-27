/** What the page's head asked core for, until erxes reads it (`beginWithStart`). */
export interface AskedStart {
  /** The first part of the page's address inside its workspace: the plugin's name on its page. */
  page: string | undefined;
  answer: Promise<Response>;
}

declare global {
  interface Window {
    erxesStart?: AskedStart;
  }
}

/**
 * Asks core for everything a workspace's page starts with, while erxes itself still loads. It runs
 * in the page's head, before every other script, as its own source text (rsbuild.config.ts): it
 * reads nothing from outside itself.
 */
export const askForStart = (address: string, orgHeader: string, frontHeader: string) => {
  const [, orgId, page] = /^\/o\/([\w-]+)(?:\/([^/]*)|$)/.exec(location.pathname) ?? [];

  if (!orgId) return;

  const isInFront = document.visibilityState === 'visible' && document.hasFocus();

  const answer = fetch(address, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [orgHeader]: orgId,
      ...(isInFront && { [frontHeader]: '1' }),
    },
    body: JSON.stringify({ page }),
  });

  // Erxes hears of a failure when it reads the answer.
  answer.catch(() => undefined);
  window.erxesStart = { page, answer };
};
