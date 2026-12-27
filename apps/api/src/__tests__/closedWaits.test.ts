import { automationRuns } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { loggedEmails } from '~/modules/email/email';
import { action, forCustomer, type StepInput } from './automations.fixture';
import { emailsTo } from './broadcasts.fixture';
import { passWhileClosed, useClosing } from './closing.fixture';
import { adminDb, useTestDatabase } from './db';
import { makeDue, settle } from './settle';

const SILENT = 'You never answered';

/** Two hours for the customer to answer; whoever doesn't is told so. */
const forAnswer: StepInput[] = [
  { id: 'wait', type: 'wait_for', event: 'core.customer.updated', amount: 2, unit: 'hours' },
  {
    id: 'check',
    type: 'branch',
    conditions: {
      match: 'all',
      rules: [{ path: 'steps.wait.output.matched', op: 'eq', value: false }],
    },
    then: [action('mail', 'core.email.send', { to: 'subject', subject: SILENT, body: SILENT })],
    else: [],
  },
];

/** How long the automation's only run waits still. */
const minutesLeft = async (automationId: string) => {
  const [run] = await adminDb()
    .select({ until: automationRuns.waitingUntil })
    .from(automationRuns)
    .where(eq(automationRuns.automationId, automationId));

  return Math.round(((run?.until?.getTime() ?? 0) - Date.now()) / 60_000);
};

/** What waits for a person while the workspace is closed, and goes on where it stopped. */
describe('waiting for a person of a closed workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useClosing();

  const customer = async (firstName: string) => {
    const primaryEmail = `one@${firstName.toLowerCase()}.mn`;
    const { id } = await t.owner().customers.create({ firstName, primaryEmail });

    await settle();

    return {
      answer: () => t.owner().customers.update({ id, lastName: 'Answered' }),
      mails: () => emailsTo(primaryEmail).map(({ subject }) => subject),
    };
  };

  it('counts an answer from just before the closing, though the limit passed meanwhile', async () => {
    const id = await t.active('Before', forCustomer('Before', forAnswer));
    const bat = await customer('Before');

    await bat.answer();
    await t.close();
    await passWhileClosed(t.ids.org, 30);
    await t.open();
    await settle();
    await makeDue();
    await settle();

    expect((await t.outputsOf(id)).wait).toMatchObject({ matched: true });
    expect(bat.mails()).toEqual([]);
  });

  it('leaves the time that was left, and only then says nobody answered', async () => {
    const id = await t.active('Silent', forCustomer('Silent', forAnswer));
    const bat = await customer('Silent');

    await passWhileClosed(t.ids.org, 1);
    await t.close();
    await passWhileClosed(t.ids.org, 30);
    await t.open();
    await settle();

    expect(await minutesLeft(id)).toBe(60);
    expect(await t.runsOf(id)).toMatchObject([{ status: 'waiting' }]);

    // Nobody answers in that hour either: the mail isn't late.
    await makeDue();
    await settle();
    expect((await t.outputsOf(id)).wait).toMatchObject({ matched: false, timedOut: true });
    expect(bat.mails()).toEqual([SILENT]);
  });

  it('gives a limit that was seconds away time for what waits in the queue', async () => {
    const id = await t.active('Nearly', forCustomer('Nearly', forAnswer));

    await customer('Nearly');
    await passWhileClosed(t.ids.org, 2);
    await t.close();
    await t.open();

    expect(await minutesLeft(id)).toBe(5);
  });

  it('lets a plain delay pass', async () => {
    loggedEmails.length = 0;

    const id = await t.active(
      'Later',
      forCustomer('Later', [
        { id: 'nap', type: 'delay', amount: 2, unit: 'hours' },
        action('mail', 'core.email.send', { to: 'subject', subject: 'Later', body: 'Hello' }),
      ]),
    );

    const bat = await customer('Later');

    await t.close();
    await passWhileClosed(t.ids.org, 5);
    await t.open();
    await settle();

    expect(await t.runsOf(id)).toMatchObject([{ status: 'succeeded' }]);
    expect(bat.mails()).toEqual(['Later']);
  });
});
