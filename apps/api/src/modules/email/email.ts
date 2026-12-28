import { orgBasePath } from '@erxes/core-contract';
import { type Db, newId, organizations, withOrg } from '@erxes/core-db';
import { z } from 'zod';
import { config } from '~/config';
import { logger } from '~/logger';
import { lateSince, MISSED } from '~/lib/lateness';
import { defineJob, describeError, type Job } from '~/modules/jobs/jobs';
import {
  AttachmentMissing,
  attachmentsOf,
  type FileAttachment,
  readAttachments,
} from './attachments';
import { type EmailOrigin, queueDeliveries, settleDelivery } from './deliveries';
import { MailConnectionOff, openMailConnection } from './mailConnections';
import { hasNoMailbox, NO_MAILBOX, NoMailbox } from './noMailbox';
import { isAuthSource } from './ramp';
import { decideAtSend } from './sendGate';
import { connectionFrom, ownFrom, serverFrom } from './sender';
import { tagHeaders } from './tagHeaders';
import { EmailPayload, type InlineImage, renderEmail } from './templates';
import { type DeliveryProvider, orgTransport, serverProvider, serverTransport } from './transport';

const log = logger.child({ component: 'email' });

interface Message {
  to: string;
  cc?: string[];
  replyTo?: string;
  /** The sender's label: with managed email it follows the organisation's name, otherwise it is the name. */
  fromName?: string;
  /**
   * Self-hosted, through its own provider: an address on a domain the provider verified
   * (`requireFromAddress`). The server's sending has none to offer, so it never gets one.
   */
  fromEmail?: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  attachments?: InlineImage[];
  /** Stored files attached to the email (a broadcast's attachments). */
  files?: FileAttachment[];
  /** Its row in the delivery log: the provider's events come back tagged with it. */
  deliveryId: string;
}

/** Sent emails while `EMAIL_DRIVER=log` (development, tests). */
export const loggedEmails: Omit<Message, 'deliveryId'>[] = [];

/** What an SMTP server answers when it refuses a message (nodemailer's error fields). */
class SmtpRefusal extends Error {
  constructor(
    message: string,
    readonly responseCode: number,
  ) {
    super(message);
  }
}

/**
 * The log driver refuses like a server would for the `.invalid` domains (RFC
 * 2606: never real): `bounce.invalid` has no such mailbox (550) and
 * `busy.invalid` asks to try later (421), so bounces and slow-downs can be
 * tried without a mail server.
 */
const logRefusal = (to: string) => {
  const domain = to.split('@')[1]?.toLowerCase();

  if (domain === 'bounce.invalid') throw new SmtpRefusal('550 5.1.1 No such user', 550);

  if (domain === 'busy.invalid') throw new SmtpRefusal('421 4.7.0 Try again later', 421);
};

/** The log driver: kept for the tests, refusing `.invalid` addresses as a server would. */
const logEmail = ({ deliveryId: _delivery, ...message }: Message, fromName: string) => {
  logRefusal(message.to);
  loggedEmails.push({
    to: message.to,
    cc: message.cc,
    replyTo: message.replyTo,
    fromName,
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers: message.headers,
    attachments: message.attachments,
    files: message.files,
  });

  if (loggedEmails.length > 100) loggedEmails.shift();
  log.info(
    { to: message.to, subject: message.subject, text: message.text },
    'email (not sent: EMAIL_DRIVER=log)',
  );
};

/** How an email goes out through a Mail service connection: from its address, managed email or not. */
const connectionRoute = async (orgId: string, connectionId: string) => {
  const { mail, transport } = await openMailConnection(orgId, connectionId);
  const { provider } = mail.server;

  return {
    provider: provider satisfies DeliveryProvider,
    send: async ({
      fromName,
      fromEmail: _fromEmail,
      attachments,
      files,
      deliveryId,
      headers,
      ...rest
    }: Message) => {
      const tag = { orgId, deliveryId, configurationSet: mail.configurationSet };

      await transport.sendMail({
        from: await connectionFrom(orgId, mail.from, fromName),
        ...rest,
        headers: { ...headers, ...tagHeaders(provider, tag) },
        attachments: attachmentsOf(attachments, files),
      });
    },
  };
};

/** The route the organisation's emails take now; `routeFor` keeps addresses without a mailbox off it. */
const openRoute = async (orgId: string, connectionId?: string | null) => {
  if (connectionId) return connectionRoute(orgId, connectionId);

  const own = config.email.managed ? null : await orgTransport(orgId);

  if (own) {
    const { provider, configurationSet } = own.settings;

    return {
      provider: provider satisfies DeliveryProvider,
      send: async ({
        fromName,
        fromEmail,
        attachments,
        files,
        deliveryId,
        headers,
        ...mail
      }: Message) => {
        await own.transport.sendMail({
          from: await ownFrom(orgId, own.settings, fromName, fromEmail),
          ...mail,
          headers: { ...headers, ...tagHeaders(provider, { orgId, deliveryId, configurationSet }) },
          attachments: attachmentsOf(attachments, files),
        });
      },
    };
  }

  const provider = serverProvider();

  return {
    provider,
    send: async (message: Message) => {
      const {
        fromName,
        fromEmail: _fromEmail,
        attachments,
        files,
        deliveryId,
        headers,
        ...mail
      } = message;

      const from = await serverFrom(orgId, fromName);

      if (config.email.driver === 'log') return logEmail(message, from.name);

      const transporter = serverTransport();

      if (!transporter) throw new Error('the server has no way to send email: set EMAIL_SMTP_URL');

      const tag = { orgId, deliveryId, configurationSet: config.email.events.sesConfigurationSet };

      await transporter.sendMail({
        from,
        ...mail,
        headers: { ...headers, ...tagHeaders(provider, tag) },
        attachments: attachmentsOf(attachments, files),
      });
    },
  };
};

/**
 * How the organisation's emails go out now: its `provider` (for the delivery
 * log, known before a try fails) and `send`, which sends one email or throws
 * the server's refusal (nodemailer's `responseCode`). With `connectionId`,
 * through that Mail service connection (`MailConnectionOff` while it isn't
 * active). Else Organization email: self-hosted, an organisation with its own
 * settings (Settings › Organization email) sends from its address through its
 * provider; the others, and every organisation with managed email, through the server's
 * from `EMAIL_FROM`'s address under the organisation's name (`sender.ts`). No server is asked for an
 * address where no mailbox can exist (`NoMailbox`), unless the emails are only logged.
 */
export const routeFor = async (orgId: string, connectionId?: string | null) => {
  const route = await openRoute(orgId, connectionId);

  if (route.provider === 'log') return route;

  return {
    provider: route.provider,
    send: async (message: Message) => {
      if (hasNoMailbox(message.to)) throw new NoMailbox(message.to);

      await route.send({ ...message, cc: message.cc?.filter((address) => !hasNoMailbox(address)) });
    },
  };
};

/** The scope's organisation (`withOrg`): its id and subdomain. */
const organizationHere = async (client: Db) => {
  const [organization] = await client
    .select({ id: organizations.id, subdomain: organizations.subdomain })
    .from(organizations)
    .limit(1);

  return organization;
};

/** An address of this server's settings, with the scope's organisation's subdomain (`withOrg`). */
export const atOrganization = async (client: Db, address: string) =>
  address.replace('{subdomain}', (await organizationHere(client))?.subdomain ?? '');

/**
 * An address on the scope's organisation's erxes server (`withOrg`): `APP_URL`, with its
 * subdomain. For core addresses (`/core/v1/…`) and origins; an app page is `appPageLink`.
 */
export const appLink = (client: Db, path: string) =>
  atOrganization(client, `${config.app.url}${path}`);

/**
 * A link to app page `path` (`/reset-password?token=…`) in the scope's organisation. Under
 * CORE_MULTI_ORG one address serves every organisation, so the page is under its `/o/<orgId>`
 * at `APP_URL`; otherwise it is at the organisation's own address (`appLink`).
 */
export const appPageLink = async (client: Db, path: string) => {
  if (!config.auth.multiOrg) return appLink(client, path);

  const organization = await organizationHere(client);

  if (!organization) throw new Error('appPageLink needs an organisation scope (withOrg)');

  return `${config.app.url}${orgBasePath(organization.id)}${path}`;
};

/** A queued email, its row in the delivery log, and the Mail service connection it goes through. */
const EmailJobPayload = EmailPayload.and(
  z.object({ deliveryId: z.string(), connectionId: z.string().optional() }),
);

/** The log row of a try; the email went already when it fails, so it is logged, not retried. */
const settle = async (...args: Parameters<typeof settleDelivery>) => {
  try {
    await settleDelivery(...args);
  } catch (error) {
    log.error({ err: error, orgId: args[0], deliveryId: args[1] }, 'email delivery not logged');
  }
};

/** Sends a queued email and logs the try; throws to try again. */
const sendQueued = async ({
  orgId,
  payload,
  lastAttempt,
}: Job<z.output<typeof EmailJobPayload>>) => {
  const rendered = payload.template === 'rendered';
  // Unknown when the route itself can't be found (the settings, the server's address).
  let provider: DeliveryProvider | null = null;

  try {
    const route = await routeFor(orgId, payload.connectionId);

    provider = route.provider;
    await route.send({
      to: payload.to,
      cc: 'cc' in payload ? payload.cc : undefined,
      replyTo: 'replyTo' in payload ? payload.replyTo : undefined,
      fromName: 'fromName' in payload ? payload.fromName : undefined,
      fromEmail: 'fromEmail' in payload ? payload.fromEmail : undefined,
      attachments: rendered ? payload.attachments : undefined,
      files: rendered ? await readAttachments(orgId, payload.fileIds ?? []) : undefined,
      deliveryId: payload.deliveryId,
      ...renderEmail(payload),
    });
  } catch (error) {
    if (error instanceof NoMailbox) {
      await settle(orgId, payload.deliveryId, { sent: false, provider, skipped: NO_MAILBOX });

      return;
    }

    // A missing file or a connection that is off doesn't come back by trying again.
    const hopeless = error instanceof AttachmentMissing || error instanceof MailConnectionOff;

    await settle(orgId, payload.deliveryId, {
      sent: false,
      provider,
      error: describeError(error),
      final: lastAttempt || hopeless,
    });

    if (hopeless) return;

    throw error;
  }

  await settle(orgId, payload.deliveryId, { sent: true, provider });
};

const emailJobOn = (queue: string, whileClosed?: string) => {
  const definition = defineJob({
    queue,
    whileClosed,
    timeoutSeconds: 60,
    retry: { attempts: 6 },
    concurrency: 5,
    payload: EmailJobPayload,
    async handle(job) {
      const { payload } = job;

      if (lateSince()) {
        await settle(job.orgId, payload.deliveryId, {
          sent: false,
          provider: null,
          error: MISSED,
          final: true,
        });

        return;
      }

      // Suppressed since it was queued, held by the ramp, or let through now.
      const go = await withOrg(job.orgId, async (tx) => {
        const decision = await decideAtSend(tx, payload.deliveryId);

        if (!decision.send && decision.until)
          await definition.enqueue(tx, { orgId: job.orgId, payload, runAt: decision.until });

        return decision.send;
      });

      if (go) await sendQueued(job);
    },
  });

  return definition;
};

export const emailJob = emailJobOn('email.send');

/** The emails someone waits for to get in (`isAuthSource`). */
export const accountEmailJob = emailJobOn(
  'email.account',
  'members sign in to a closed workspace to read why, and its owners are told that it closed',
);

/** An email to queue; `customerId` when it goes to a customer (their timeline shows it). */
type Outgoing = EmailPayload & { customerId?: string | null };

/**
 * Queues emails in the caller's transaction (rolled back = never sent), each
 * with its row in the delivery log; the `email.send` job delivers them,
 * retrying when the server refuses. A suppressed address's is held back
 * (`queueDeliveries`), as is a sign-in email past the hourly cap; callers
 * answer as if it was sent, so a reset form never tells either. One the
 * sending ramp holds waits in its job until the ramp's next window (`held`).
 * `suppressed` counts both kinds not sent.
 */
export const sendEmail = async (
  client: Db,
  orgId: string,
  email: Outgoing | Outgoing[],
  origin: EmailOrigin,
) => {
  const emails = (Array.isArray(email) ? email : [email]).map(({ customerId, ...payload }) => ({
    id: newId(),
    customerId,
    payload,
  }));

  const holds = await queueDeliveries(
    client,
    origin,
    emails.map(({ id, customerId, payload }) => ({
      id,
      customerId,
      to: payload.to,
      subject: renderEmail(payload).subject,
    })),
  );

  const untilOf = (id: string) => {
    const hold = holds.get(id);

    return hold?.status === 'held' ? hold.until : undefined;
  };

  const jobs = emails.filter(({ id }) => !holds.has(id) || untilOf(id));

  await (isAuthSource(origin.source) ? accountEmailJob : emailJob).enqueueAll(
    client,
    jobs.map(({ id, payload }) => ({
      orgId,
      payload: { ...payload, deliveryId: id, connectionId: origin.connectionId ?? undefined },
      runAt: untilOf(id),
    })),
  );

  const held = jobs.filter(({ id }) => untilOf(id)).length;

  return {
    queued: jobs.length - held,
    held,
    suppressed: emails.length - jobs.length,
  };
};
