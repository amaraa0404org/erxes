import { createTransport } from 'nodemailer';
import { config } from '~/config';
import { logger } from '~/logger';
import { loggedEmails } from '../email/email';

const log = logger.child({ component: 'account codes' });

/** Whether this server can email a person before any organisation is known. */
export const canEmailCodes = () =>
  config.email.driver === 'log' ? !config.isProduction : Boolean(config.email.smtpUrl);

/** The email with a code: the sign-in page's colours, and digits big enough to read off a phone. */
const codeEmail = (code: string, minutes: number) => {
  const subject = `${code} is your erxes code`;

  const html = `<!doctype html><html lang="en"><head><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:32px 16px;background:#f3f3fb;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden">
<tr><td style="padding:28px 32px;background:#1c1552;background-image:linear-gradient(120deg,#4f46e5,#2f5fb3 55%,#1c1552);color:#ffffff;font-size:26px;font-weight:600;letter-spacing:-.02em">erxes</td></tr>
<tr><td style="padding:36px 32px 8px;font-size:22px;font-weight:600;letter-spacing:-.01em">Your sign-in code</td></tr>
<tr><td style="padding:16px 32px"><div style="padding:20px;background:#f3f3fb;border-radius:12px;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:36px;font-weight:700;letter-spacing:.28em;text-indent:.28em;color:#4f46e5">${code}</div></td></tr>
<tr><td style="padding:8px 32px 36px;font-size:14px;line-height:1.6;color:#71717a">Works once, for ${minutes} minutes. Didn't ask for it? Ignore this email.</td></tr>
</table></body></html>`;

  const text = `Your erxes sign-in code: ${code}\n\nWorks once, for ${minutes} minutes. Didn't ask for it? Ignore this email.`;

  return { subject, html, text };
};

/** Sends a code from the server itself: the person may have no workspace yet. */
export const deliverCode = async (email: string, code: string, minutes: number) => {
  const { subject, html, text } = codeEmail(code, minutes);

  if (config.email.driver === 'log' || !config.email.smtpUrl) {
    loggedEmails.push({ to: email, subject, html, text });
    log.info({ to: email, subject }, 'email (not sent: EMAIL_DRIVER=log)');

    return;
  }

  await createTransport(config.email.smtpUrl).sendMail({
    from: config.email.from,
    to: email,
    subject,
    html,
    text,
  });
};
