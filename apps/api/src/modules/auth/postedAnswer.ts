import { text, type Request, type Response } from 'express';
import { randomToken } from '~/lib/crypto';
import { escapeHtml } from '../email/templates';

const AGAIN = 'again';

/** Reads the form a service sends the browser back with. A signed SAML answer runs to 100 kB. */
export const readPostedForm = text({ type: 'application/x-www-form-urlencoded', limit: '1mb' });

/** The form of a service that answers with one: SAML, or OpenID Connect's `form_post`. */
export const postedForm = (req: Request) => {
  const body: unknown = req.body;

  return typeof body === 'string' ? new URLSearchParams(body) : null;
};

/** Whether the form comes straight from the service, and not from `postAgain`'s page. */
export const isFirstPost = (req: Request) => req.query[AGAIN] === undefined;

/**
 * A page of ours that posts the same form again. Browsers leave a `lax` cookie out of another
 * site's post, so without this the attempt this browser started would be missing.
 */
export const postAgain = (res: Response, address: string, form: URLSearchParams) => {
  const nonce = randomToken(16);

  const fields = [...form]
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`,
    )
    .join('');

  return res
    .set({
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin',
    })
    .type('html')
    .send(
      `<!doctype html><html><head><meta charset="utf-8"><title>erxes</title></head><body><form method="post" action="${escapeHtml(address)}?${AGAIN}=1">${fields}<noscript><button>Continue</button></noscript></form><script nonce="${nonce}">document.forms[0].submit()</script></body></html>`,
    );
};
