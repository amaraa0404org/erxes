import { config } from '~/config';
import { requestInfo } from '~/http/requestContext';
import { logger } from '~/logger';
import { describeDevice } from '../audit/alertRules';
import { sendFromServer } from '../email/serverEmail';
import { escapeHtml } from '../email/templates';
import { canEmailCodes } from './codeEmail';
import { emailPage } from './emailPage';

const log = logger.child({ component: 'security email' });

/** Where a person sees and changes how they sign in: on the sign-in server, or in erxes. */
const page = () =>
  `${config.app.url}${config.signInServer.home ? '/security' : '/profile/security'}`;

/**
 * Tells the account's address that a passkey came or went, so a change somebody else made doesn't
 * go unseen. The change stands whether or not the email leaves.
 */
export const tellOfPasskey = async (to: string, change: 'added' | 'removed', name: string) => {
  if (!canEmailCodes()) return;

  const { ip, userAgent } = requestInfo();
  const subject = `A passkey was ${change} ${change === 'added' ? 'to' : 'from'} your erxes account`;
  const from = `${describeDevice(userAgent)}${ip ? ` (${ip})` : ''}`;
  const row = 'font-size:14px;line-height:1.6';

  const html = emailPage(subject, [
    `<tr><td style="padding:8px 32px;${row}"><b>${escapeHtml(name)}</b><br>${escapeHtml(from)}</td></tr>`,
    `<tr><td style="padding:8px 32px 36px;${row};color:#71717a">Wasn't you? <a href="${page()}" style="color:#4f46e5">Check your sign-in</a></td></tr>`,
  ]);

  const text = `${subject}\n\n${name}\n${from}\n\nWasn't you? Check your sign-in: ${page()}`;

  await sendFromServer({ to, subject, html, text }).catch((error: unknown) =>
    log.error({ err: error }, 'the email about a passkey was not sent'),
  );
};
