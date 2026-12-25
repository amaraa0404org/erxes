import { createTransport, type Transporter } from 'nodemailer';
import type MailMessage from 'nodemailer/lib/mailer/mail-message';
import type { SentMessageInfo } from 'nodemailer/lib/sendmail-transport';
import { callbackify } from 'node:util';
import { inOrder } from '~/lib/sequence';

/** A Worker's `send_email` binding: takes one finished message for one address. */
export type SendMail = (message: { from: string; to: string; raw: string }) => Promise<unknown>;

/** What Cloudflare refuses now and takes later; every other refusal stands. */
const LATER = new Set([
  'E_DAILY_LIMIT_EXCEEDED',
  'E_EMAIL_SENDING_NOT_READY',
  'E_INTERNAL_SERVER_ERROR',
  'E_RATE_LIMIT_EXCEEDED',
]);

/** The address itself is the reason: it bounced or complained before, or its server said no. */
const NO_MAILBOX = new Set(['E_DELIVERY_FAILED', 'E_RECIPIENT_SUPPRESSED']);

const codeOf = (error: unknown) =>
  error instanceof Error && 'code' in error ? String(error.code) : '';

/** Cloudflare's refusal with the `responseCode` an SMTP server would answer. */
const refusalOf = (error: unknown) => {
  const code = codeOf(error);

  // The call itself failed: nothing says the message was refused.
  if (!code) return error;

  const responseCode = LATER.has(code) ? 451 : NO_MAILBOX.has(code) ? 550 : 554;

  return Object.assign(new Error(`Cloudflare: ${code}`, { cause: error }), { responseCode });
};

/** Nodemailer over Cloudflare's own sending, which a Worker reaches in place of an SMTP server. */
export const cloudflareMail = (send: SendMail): Transporter => {
  const deliver = async ({ message }: MailMessage<SentMessageInfo>): Promise<SentMessageInfo> => {
    const envelope = message.getEnvelope();
    const raw = (await message.build()).toString();

    await inOrder(envelope.to, async (to) => {
      try {
        await send({ from: envelope.from || '', to, raw });
      } catch (error) {
        throw refusalOf(error);
      }
    });

    return { envelope, messageId: message.messageId(), response: '' };
  };

  return createTransport<SentMessageInfo>({
    name: 'cloudflare',
    version: '1',
    send: callbackify(deliver),
  });
};
