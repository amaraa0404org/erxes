import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { bindings, setBindings } from '~/lib/platform';
import { routeFor } from '~/modules/email/email';
import { hasNoMailbox } from '~/modules/email/noMailbox';
import { deliverCode } from '~/modules/personal/codeEmail';
import { useBroadcasts } from './broadcasts.fixture';
import { useTestDatabase } from './db';
import { settle } from './settle';

/** Made-up people have such addresses; a real mail server is never asked for them. */
describe('an address where no mailbox can exist', () => {
  useTestDatabase();

  const t = useBroadcasts();
  const before = { bindings: bindings(), driver: config.email.driver };
  const asked: string[] = [];

  beforeAll(() => {
    Object.assign(config.email, { driver: 'cloudflare' });
    setBindings({ sendMail: async ({ to }) => asked.push(to) });
  });

  beforeEach(() => {
    asked.length = 0;
  });

  afterAll(() => {
    setBindings(before.bindings);
    Object.assign(config.email, { driver: before.driver });
  });

  const logged = async (search: string) => (await t.owner().emails.deliveries({ search })).data;

  it('is one under a name kept for examples and tests, whatever its case', () => {
    const made = [
      'a@acme.example',
      'a@EXAMPLE.com',
      'a@mail.example.org',
      'a@x.test.',
      'a@localhost',
    ];

    const real = ['a@example.mn', 'a@myexample.com', 'a@test.com', 'a@latest', 'a@example.com.mn'];

    expect(made.filter((address) => !hasNoMailbox(address))).toEqual([]);
    expect(real.filter(hasNoMailbox)).toEqual([]);
  });

  it('gets no email, which the log says, and the invitation waits as any other', async () => {
    const invited = await t.owner().users.invite({ email: 'nara@acme.example', role: 'member' });

    await t.owner().users.invite({ email: 'nara@acme.mn', role: 'member' });
    await settle();

    expect(asked).toEqual(['nara@acme.mn']);
    expect(await logged('nara@acme.example')).toMatchObject([
      { source: 'account', status: 'suppressed', error: 'no_mailbox', attempts: 0, sentAt: null },
    ]);
    expect(await t.owner().users.get({ id: invited.id })).toMatchObject({ status: 'invited' });
  });

  it('is left out of an email’s copies', async () => {
    const route = await routeFor(t.ids.org);

    await route.send({
      to: 'bold@acme.mn',
      cc: ['made@up.test', 'dana@acme.mn'],
      subject: 'Hi',
      html: '<p>Hi</p>',
      text: 'Hi',
      deliveryId: 'copies',
    });

    expect(asked).toEqual(['bold@acme.mn', 'dana@acme.mn']);
  });

  it('uses nothing of the day’s emails', async () => {
    const { sentToday } = await t.owner().emails.limits({});

    await t.hr().emails.send({
      to: ['bold@acme.mn'],
      subject: 'Hi',
      body: 'Hi',
    });
    await t.hr().emails.send({ to: ['bold@up.test'], subject: 'Hi', body: 'Hi' });
    await settle();

    expect(asked).toEqual(['bold@acme.mn']);
    expect(await t.owner().emails.limits({})).toMatchObject({ sentToday: sentToday + 1 });
  });

  it('holds up no broadcast: the others get theirs, and it ends', async () => {
    await t.customersIn('made-up', [
      { primaryEmail: 'one@shop.example' },
      { primaryEmail: 'two@shop.mn' },
      { primaryEmail: 'three@shop.example' },
    ]);

    const draft = await t.emailTo('made-up');

    await t.owner().broadcasts.send({ id: draft.id });
    await settle();

    expect(asked).toEqual(['two@shop.mn']);
    expect(await t.owner().broadcasts.get({ id: draft.id })).toMatchObject({ status: 'sent' });

    const { data } = await t.owner().broadcasts.recipients({ id: draft.id });

    const statusOf = Object.fromEntries(
      data.map(({ address, status, reason }) => [address, [status, reason]]),
    );

    expect(statusOf).toEqual({
      'one@shop.example': ['failed', 'no_mailbox'],
      'two@shop.mn': ['sent', null],
      'three@shop.example': ['failed', 'no_mailbox'],
    });
    // It is no bounce: nothing is noted against the address.
    expect((await t.owner().suppressions.list({})).data).toEqual([]);
  });

  it('is told of no test email, and its sign-in code is made all the same', async () => {
    expect(await t.owner().emails.sendTest({ to: 'me@acme.example' })).toEqual({
      ok: false,
      error: 'No mailbox can exist at me@acme.example',
    });
    await expect(deliverCode('me@acme.example', '123456', 10)).resolves.toBeUndefined();
    expect(asked).toEqual([]);
  });
});
