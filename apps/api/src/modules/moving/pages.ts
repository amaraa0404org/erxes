import type { Response } from 'express';
import { randomToken } from '~/lib/crypto';
import { escapeHtml } from '../email/templates';
import type { MovedSettings } from './movedSettings';

/**
 * The two pages a browser passes on its way from an old address to today's. They have no words and
 * no place in its history: the first posts what the browser kept there, the second puts it down
 * here. Their scripts are text, since a bundler changes a function's own source.
 */

/** The name of the form's one field. */
export const FIELD = 'moved';

/** The most the first page sends, in bytes: the smallest values first, so drafts come before caches. */
const MOST = 2_000_000;

/** The background of the app in the theme they chose, so nobody working in the dark sees white. */
const THEME = `
  const paint = (theme) => {
    const dark = theme?.includes('dark') ||
      (!theme?.includes('light') && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.style.cssText = dark
      ? 'color-scheme:dark;background:oklch(0.2044 0 0)'
      : 'color-scheme:light;background:oklch(1 0 0)';
  };
  const themeHere = () => { try { return localStorage.getItem('erxes:ui:theme'); } catch { return null; } };`;

const LEAVING = `${THEME}
  paint(themeHere());
  const kept = {};
  try {
    const size = (text) => new TextEncoder().encode(JSON.stringify(text)).length + 1;
    let room = ${MOST};
    Object.entries(localStorage)
      .map(([name, value]) => [name, value, size(name) + size(value)])
      .sort((one, other) => one[2] - other[2])
      .forEach(([name, value, bytes]) => { if ((room -= bytes) >= 0) kept[name] = value; });
  } catch {}
  const form = document.forms[0];
  form.elements[0].value = JSON.stringify({ ticket: data.ticket, to: data.to + location.hash, kept });
  form.submit();`;

const ARRIVING = `${THEME}
  paint(themeHere() ?? data.theme);
  const MEMBERS = 'erxes:account:members';
  const MOVED = 'erxes:ui:moved:' + data.org;
  const put = (rows) => rows.forEach(([name, value]) => {
    if (localStorage.getItem(name) === null) localStorage.setItem(name, value);
  });
  const putDown = ({ member, own }) => {
    const moved = localStorage.getItem(MOVED);
    if (moved === 'all') return;
    if (!moved) {
      localStorage.setItem(MOVED, 'views');
      put(data.views);
    }
    const members = (localStorage.getItem(MEMBERS) ?? '').split(',').filter(Boolean);
    const whose = members.find((entry) => entry.startsWith(data.org + ':'));
    const now = data.org + ':' + (member ?? '*');
    if (!own || (whose && whose !== now && whose !== data.org + ':*')) return;
    localStorage.setItem(MOVED, 'all');
    localStorage.setItem(MEMBERS, [...members.filter((entry) => entry !== whose), now].join(','));
    put(data.own);
  };
  (async () => {
    try {
      const answer = await fetch('/core/v1/arrive/finish', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ticket: data.ticket }),
      });
      if (answer.ok) putDown(await answer.json());
    } catch {}
    location.replace(data.to);
  })();`;

interface Page {
  script: string;
  data: object;
  body?: string;
  policy: string;
}

const send = (res: Response, { script, data, body = '', policy }: Page) => {
  const nonce = randomToken(16);

  res
    .set({
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; ${policy}; base-uri 'none'; frame-ancestors 'none'`,
      'Cache-Control': 'no-store',
      // The address it goes to checks where it comes from, and learns no more than that.
      'Referrer-Policy': 'strict-origin',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    })
    .type('html')
    .send(
      `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>erxes</title></head><body>${body}<script nonce="${nonce}">(() => {
  const data = ${JSON.stringify(data).replaceAll('<', '\\u003c')};${script}
})()</script></body></html>`,
    );
};

/** At the old address: on to page `to` of `origin`, with the ticket and what the browser kept. */
export const leavingPage = (
  res: Response,
  { origin, ...data }: { origin: string; to: string; ticket: string },
) =>
  send(res, {
    script: LEAVING,
    data,
    policy: `form-action ${origin}`,
    body: `<form method="post" enctype="text/plain" accept-charset="utf-8" action="${escapeHtml(origin)}/core/v1/arrive"><input type="hidden" name="${FIELD}"></form><noscript><meta http-equiv="refresh" content="0;url=${escapeHtml(`${origin}${data.to}`)}"></noscript>`,
  });

/** At today's: signs in with the ticket, puts down what the browser kept, opens the page. */
export const arrivingPage = (
  res: Response,
  data: { org: string; to: string; ticket: string; theme?: string } & MovedSettings,
) => send(res, { script: ARRIVING, data, policy: "connect-src 'self'" });
