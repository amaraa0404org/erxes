import { config } from '~/config';
import { sendFromServer } from '../email/serverEmail';
import { serverTransport } from '../email/transport';
import { emailPage } from './emailPage';

/** Whether this server can email a person before any organisation is known. */
export const canEmailCodes = () =>
  config.email.driver === 'log' ? !config.isProduction : serverTransport() !== null;

/** The email with a code: the sign-in page's colours, and digits big enough to read off a phone. */
const codeEmail = (code: string, minutes: number) => {
  const subject = `${code} is your erxes code`;

  const html = emailPage('Your sign-in code', [
    `<tr><td style="padding:16px 32px"><div style="padding:20px;background:#f3f3fb;border-radius:12px;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:36px;font-weight:700;letter-spacing:.28em;text-indent:.28em;color:#4f46e5">${code}</div></td></tr>`,
    `<tr><td style="padding:8px 32px 36px;font-size:14px;line-height:1.6;color:#71717a">Works once, for ${minutes} minutes. Didn't ask for it? Ignore this email.</td></tr>`,
  ]);

  const text = `Your erxes sign-in code: ${code}\n\nWorks once, for ${minutes} minutes. Didn't ask for it? Ignore this email.`;

  return { subject, html, text };
};

/** Sends a code from the server itself: the person may have no workspace yet. */
export const deliverCode = (email: string, code: string, minutes: number) =>
  sendFromServer({ to: email, ...codeEmail(code, minutes) });
