import type { DryRunStep } from '@erxes/core-contract';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { onPaid, useActionRuns } from './actionRuns';
import { action, type DefinitionInput } from './automations.fixture';
import { useTestDatabase } from './db';
import { settle } from './settle';

const inputOf = (trace: DryRunStep[], stepId: string) =>
  trace.find((line) => line.stepId === stepId)?.input;

/** erxes keeps ₮1,000 as 100000: what people read says 1,000, what other systems get says 100000. */
describe('money in automations', { timeout: 180_000 }, () => {
  useTestDatabase();

  const t = useActionRuns();

  /** What each step of `definition` would send for `payload`. */
  const dryRun = async (definition: DefinitionInput, payload: Record<string, unknown>) => {
    const { id } = await t.owner().automations.create({ name: 'Dry', definition });
    const { trace, problems } = await t.owner().automations.test({ id, payload });

    expect(problems).toEqual([]);

    return trace;
  };

  beforeAll(async () => {
    await t.client(await t.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '2.0.0',
      events: [
        {
          type: 'hr.bonus.paid',
          label: 'Bonus paid',
          record: 'Bonus',
          fields: [
            { key: 'amount', label: 'Amount', type: 'number', money: true },
            { key: 'days', label: 'Days', type: 'number' },
          ],
        },
      ],
      actions: [
        {
          type: 'hr.bonus.add',
          label: 'Add a bonus',
          fields: [
            { key: 'amount', label: 'Amount', type: 'number' },
            { key: 'reason', label: 'Reason', type: 'text' },
          ],
          outputs: [{ key: 'total', label: 'Total', type: 'number', money: true }],
        },
      ],
    });
  });

  it('tells the team whole tögrög and bills the next invoice the same amount', async () => {
    const id = await t.active(
      'Bill again',
      onPaid('again-1', [
        action('tell', 'core.notification.send', {
          userIds: [t.ids.owner],
          title: 'Paid ₮{{event.payload.amount}}',
          body: '{{event.payload.paidAmount | number}}',
        }),
        action('bill', 'test.invoice.create', {
          amount: '{{event.payload.amount}}',
          currency: '{{event.payload.currency}}',
          description: 'After ₮{{event.payload.amount}}',
        }),
        action('told', 'core.notification.send', {
          userIds: [t.ids.owner],
          title: 'Billed {{steps.bill.output.amount}} {{steps.bill.output.currency}}',
        }),
      ]),
    );

    await t.paidInvoice('again-1');
    await settle();

    const run = await t.onlyRun(id);
    const inputs = Object.fromEntries(run.steps.map((step) => [step.stepId, step.input]));

    expect((await t.runsOf(id))[0]?.status).toBe('succeeded');
    expect(inputs).toMatchObject({
      tell: { title: 'Paid ₮1,000', body: 1000 },
      bill: { amount: 100_000, description: 'After ₮1,000' },
      told: { title: 'Billed 1,000 MNT' },
    });
    expect((await t.outputsOf(id)).bill).toMatchObject({ amount: 100_000, currency: 'MNT' });
  });

  it('keeps the smallest unit in what a web address gets, and whole units in its texts', async () => {
    const trace = await dryRun(
      {
        trigger: { kind: 'event', event: 'core.payment.paid' },
        steps: [
          action('post', 'core.webhook.post', {
            url: 'https://example.com/?amount={{event.payload.amount}}',
            body: { amount: '{{event.payload.amount}}', text: 'Paid {{event.payload.amount}}' },
          }),
        ],
      },
      { amount: 1250, currency: 'USD' },
    );

    expect(inputOf(trace, 'post')).toEqual({
      url: 'https://example.com/?amount=1250',
      body: { amount: 1250, text: 'Paid 12.50' },
    });
  });

  it('reads a product’s price in its currency, which may have no decimals', async () => {
    const { id: productId } = await t.owner().products.create({
      kind: 'goods',
      name: 'Tea',
      code: 'TEA',
      price: 1500,
      currency: 'JPY',
    });

    const trace = await dryRun(
      {
        trigger: { kind: 'event', event: 'core.product.updated' },
        steps: [
          action('tell', 'core.notification.send', {
            userIds: [t.ids.owner],
            title:
              '{{event.payload.price}} MNT, {{event.payload.productId -> product.price}} {{event.payload.productId -> product.currency}}',
          }),
        ],
      },
      { productId, price: 150_000_000, currency: 'MNT' },
    );

    expect(inputOf(trace, 'tell')).toMatchObject({ title: '1,500,000 MNT, 1,500 JPY' });
  });

  it('converts the amounts a plugin marks as money, and hands its number inputs the stored one', async () => {
    const trace = await dryRun(
      {
        trigger: { kind: 'event', event: 'hr.bonus.paid' },
        steps: [
          action('add', 'hr.bonus.add', {
            amount: '{{event.payload.amount}}',
            reason: '₮{{event.payload.amount | default: "0"}} for {{event.payload.days}} days',
          }),
        ],
      },
      { amount: 150_000, days: 1200 },
    );

    expect(inputOf(trace, 'add')).toEqual({ amount: 150_000, reason: '₮1,500 for 1200 days' });
  });
});
