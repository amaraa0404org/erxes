import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { bindings, setBindings } from '~/lib/platform';
import { cloudflareMail, type SendMail } from '~/modules/email/cloudflareMail';
import { canEmailCodes, deliverCode } from '~/modules/personal/codeEmail';

type Sent = Parameters<SendMail>[0];

const refusing = (code: string) =>
  cloudflareMail(async () => {
    throw Object.assign(new Error('refused'), { code });
  });

const MAIL = { from: 'erxes <no-reply@example.test>', to: 'nara@example.test', text: 'Hi' };

describe('email through Cloudflare', () => {
  const before = { bindings: bindings(), driver: config.email.driver };

  afterEach(() => {
    setBindings(before.bindings);
    Object.assign(config.email, { driver: before.driver });
  });

  it('sends each address its own copy of one message', async () => {
    const sent: Sent[] = [];

    await cloudflareMail(async (message) => sent.push(message)).sendMail({
      ...MAIL,
      cc: ['bold@example.test'],
      subject: 'Сайн уу',
    });

    expect(sent.map(({ from, to }) => ({ from, to }))).toEqual([
      { from: 'no-reply@example.test', to: 'nara@example.test' },
      { from: 'no-reply@example.test', to: 'bold@example.test' },
    ]);
    expect(sent[0]?.raw).toMatch(/^Message-ID: </m);
    expect(sent[0]?.raw).toMatch(/^Cc: bold@example\.test/m);
    expect(sent[1]?.raw).toBe(sent[0]?.raw);
  });

  it('answers a refusal as an SMTP server does: later, no such mailbox, or never', async () => {
    await expect(refusing('E_DAILY_LIMIT_EXCEEDED').sendMail(MAIL)).rejects.toMatchObject({
      responseCode: 451,
    });
    await expect(refusing('E_RECIPIENT_SUPPRESSED').sendMail(MAIL)).rejects.toMatchObject({
      responseCode: 550,
    });
    await expect(refusing('E_VALIDATION_ERROR').sendMail(MAIL)).rejects.toMatchObject({
      responseCode: 554,
    });
  });

  it('carries sign-in codes once the Worker is bound to it', async () => {
    const sent: Sent[] = [];

    Object.assign(config.email, { driver: 'cloudflare' });
    expect(canEmailCodes()).toBe(false);

    setBindings({ sendMail: async (message) => sent.push(message) });
    expect(canEmailCodes()).toBe(true);
    await deliverCode('nara@example.test', '123456', 10);

    expect(sent).toMatchObject([{ to: 'nara@example.test' }]);
    expect(sent[0]?.raw).toContain('Subject: 123456 is your erxes code');
  });
});
