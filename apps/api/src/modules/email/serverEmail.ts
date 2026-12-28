import { config } from '~/config';
import { logger } from '~/logger';
import { loggedEmails } from './email';
import { hasNoMailbox } from './noMailbox';
import { sendThrough, serverTransport } from './transport';

const log = logger.child({ component: 'server email' });

/**
 * Sends an email from the server itself, not from an organisation: to a person who may have none,
 * or whose address an organisation must not see (its own provider and delivery log would show it).
 */
export const sendFromServer = async (email: {
  to: string;
  subject: string;
  html: string;
  text: string;
}) => {
  const transport = serverTransport();

  if (!transport) {
    loggedEmails.push(email);
    log.info({ to: email.to, subject: email.subject }, 'email (not sent: EMAIL_DRIVER=log)');

    return;
  }

  if (hasNoMailbox(email.to)) {
    log.info({ subject: email.subject }, 'email not sent: no mailbox can exist at its address');

    return;
  }

  await sendThrough(transport, { from: config.email.from, ...email });
};
