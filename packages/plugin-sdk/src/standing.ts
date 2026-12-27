/**
 * How an organisation stands. A plugin asks in the statement that finds whose call it is, with its
 * own database role, which costs no extra trip:
 *
 * ```sql
 * select org_id, core_workspace_standing(org_id) as standing from frontline_channels where id = $1
 * ```
 *
 * `core_workspace_open(org_id)` is the same as yes or no, for a statement that walks over rows.
 */
export type WorkspaceStanding = 'open' | 'paused' | 'deleted';

/** How long a sender waits before it asks a paused organisation again, in seconds. */
export const PAUSED_RETRY_AFTER = 3600;

const ANSWERS = {
  paused: {
    status: 503,
    code: 'WORKSPACE_PAUSED',
    message: 'This workspace is closed for now',
    page: { en: 'Closed for now', mn: 'Түр хаалттай байна' },
  },
  deleted: {
    status: 410,
    code: 'WORKSPACE_GONE',
    message: 'This workspace was deleted',
    page: { en: 'This page is gone', mn: 'Энэ хуудас байхгүй болсон' },
  },
} as const;

/** What the caller sent that decides how it is told. */
interface Asked {
  method?: string | undefined;
  accept?: string | undefined;
  acceptLanguage?: string | undefined;
}

/** The first of the two languages a browser names. */
const languageOf = (acceptLanguage = '') =>
  /^(?:(?!\ben\b).)*\bmn\b/i.test(acceptLanguage) ? 'mn' : 'en';

const page = (language: 'en' | 'mn', title: string) => `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="robots" content="noindex"><title>${title}</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:500 20px system-ui,sans-serif;color:light-dark(#18181b,#fafafa);background:light-dark(#fafafa,#18181b)}main{display:grid;justify-items:center;gap:16px;padding:24px;text-align:center}svg{color:light-dark(#71717a,#a1a1aa)}</style></head>
<body><main><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>${title}</main></body></html>`;

export interface ClosedAnswer {
  status: 503 | 410;
  headers: Record<string, string>;
  body: string;
}

/**
 * What a call from outside gets while its organisation is closed: null when it is open. Paused is
 * 503 with `Retry-After`, so a sender comes back; deleted, or no such organisation (null), is 410.
 * A browser that asks for a page gets one, in English or Mongolian; everything else gets JSON.
 *
 * One address for many organisations (a provider's app) answers the provider as usual instead, and
 * drops what is for the closed one.
 */
export const closedAnswer = (
  standing: WorkspaceStanding | null,
  { method = 'GET', accept = '', acceptLanguage }: Asked = {},
): ClosedAnswer | null => {
  if (standing === 'open') return null;

  const { status, code, message, page: titles } = ANSWERS[standing ?? 'deleted'];
  const wantsPage = method === 'GET' && accept.includes('text/html');
  const language = languageOf(acceptLanguage);

  return {
    status,
    headers: {
      'Content-Type': wantsPage ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(wantsPage && {
        'Content-Security-Policy':
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors *; sandbox",
      }),
      ...(status === 503 && { 'Retry-After': String(PAUSED_RETRY_AFTER) }),
    },
    body: wantsPage
      ? page(language, titles[language])
      : JSON.stringify({ defined: true, code, status, message }),
  };
};
