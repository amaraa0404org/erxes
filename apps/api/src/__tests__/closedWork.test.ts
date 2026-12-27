import { broadcastRecipients } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { MISSED } from '~/lib/lateness';
import { recoverAgents } from '~/modules/agents/recovery';
import { loggedEmails } from '~/modules/email/email';
import { liveHub } from '~/modules/live/hub';
import { follow, textOf, userMessage } from './assistantChat';
import { action, forCustomer } from './automations.fixture';
import { audienceOf, emailsTo, say } from './broadcasts.fixture';
import { age, useClosing, waitingOf } from './closing.fixture';
import { adminDb, useTestDatabase } from './db';
import { connectProvider, fakeModel } from './fakeModel';
import { startLive } from './liveStream';
import { settle } from './settle';
import { teamAgent } from './teamAgent';

const KEY = 'fake-kimi-key-for-tests-0777';

const PEOPLE = 90;

const execute = (statement: string) => adminDb().execute(sql.raw(statement));

/** How many of a broadcast's copies are at this status. */
const copiesAt = async (id: string, status: 'queued' | 'sent' | 'skipped') =>
  (
    await adminDb()
      .select({ status: broadcastRecipients.status })
      .from(broadcastRecipients)
      .where(eq(broadcastRecipients.broadcastId, id))
  ).filter((recipient) => recipient.status === status).length;

/** The model writes its first answer slowly, and `close` runs as it begins. */
const closeWhileItWrites = (
  model: Awaited<ReturnType<typeof fakeModel>>,
  close: () => Promise<unknown>,
) => {
  const asked = { times: 0 };

  model.script(() => {
    asked.times += 1;

    if (asked.times > 1) return { text: 'Twelve customers.' };

    void close();

    return { text: 'This answer is never finished at all '.repeat(5), delayMs: 400 };
  });

  return asked;
};

/** What goes on in a workspace when it is closed in the middle of it, and once it is open again. */
describe('the work of a closed workspace', { timeout: 240_000 }, () => {
  useTestDatabase();

  const t = useClosing();
  let model: Awaited<ReturnType<typeof fakeModel>>;

  beforeAll(async () => {
    model = await fakeModel(KEY);
    Object.assign(config.assistant.endpoints, { kimi: model.url });
    await connectProvider(t.owner(), KEY);
    await startLive();
  });

  afterAll(async () => {
    await liveHub().stop();
    await model.close();
  });

  beforeEach(async () => {
    await t.open();
    await settle();
    t.posted.paths = [];
    t.posted.then = null;
    loggedEmails.length = 0;
  });

  /** Open again, and what waits out a retry is due. */
  const openAndSettle = async () => {
    await t.open();
    await settle();
    await age(t.ids.org, 0);
    await settle();
  };

  /** An automation that notes, posts, emails and notes again for a new customer of this name. */
  const chain = (name: string) =>
    t.active(
      name,
      forCustomer(name, [
        action('before', 'core.note.add', { body: 'before' }),
        action('post', 'core.webhook.post', { url: t.receiverUrl(`/${name}`) }),
        action('mail', 'core.email.send', { to: 'subject', subject: 'Hi', body: 'Hello' }),
        action('after', 'core.note.add', { body: 'after' }),
      ]),
    );

  const outcomeOf = async (id: string) => {
    const { run, steps } = await t.onlyRun(id);

    return [run.status, ...steps.map(({ stepId, status, error }) => [stepId, status, error])];
  };

  /** A broadcast to 90, closed by Postgres itself as its first block is written down as sent. */
  const closedAfterFirstBlock = async (group: string) => {
    await execute(`insert into core_customers (id, org_id, primary_email, code, state)
      select '${group}' || n, '${t.ids.org}', n || '@${group}.mn', '${group}-' || n, 'customer'
      from generate_series(1, ${PEOPLE}) n`);

    const { id } = await t.owner().broadcasts.create({
      name: group,
      channel: 'email',
      filter: audienceOf(group),
      subject: 'Hi',
      content: say('Hi'),
    });

    await execute(`create function close_${group}() returns trigger language plpgsql security definer as $$
      begin
        insert into core_entitlements (org_id, org_status) values ('${t.ids.org}', 'suspended')
        on conflict (org_id) do update set org_status = 'suspended';
        return null;
      end $$`);
    await execute(`create trigger close_${group} after update on core_broadcast_recipients
      for each row when (new.status = 'sent') execute function close_${group}()`);
    await t.owner().broadcasts.send({ id });
    await settle();
    await execute(`drop trigger close_${group} on core_broadcast_recipients`);

    const [sent, queued] = [await copiesAt(id, 'sent'), await copiesAt(id, 'queued')];

    expect(Math.min(sent, queued)).toBeGreaterThan(0);
    expect(sent + queued).toBe(PEOPLE);

    return { id, sent };
  };

  describe('automations', () => {
    it('ends the step in hand, starts no other, and goes on from there', async () => {
      const id = await chain('Middle');

      t.posted.then = t.close;
      await t.owner().customers.create({ firstName: 'Middle', primaryEmail: 'm@middle.mn' });
      await settle();

      expect(t.posted.paths).toEqual(['/Middle']);
      expect(emailsTo('m@middle.mn')).toEqual([]);
      expect((await waitingOf(t.ids.org)).every(({ blocked }) => blocked)).toBe(true);

      await openAndSettle();
      expect(await outcomeOf(id)).toEqual([
        'succeeded',
        ['before', 'succeeded', null],
        ['post', 'succeeded', null],
        ['mail', 'succeeded', null],
        ['after', 'succeeded', null],
      ]);
      expect(t.posted.paths).toEqual(['/Middle']);
      expect(emailsTo('m@middle.mn')).toHaveLength(1);
    });

    it('writes to no person more than a day late, and does the rest', async () => {
      const id = await chain('Late');

      const { webhook } = await t.owner().webhooks.create({
        url: t.receiverUrl('/hook'),
        eventTypes: ['core.customer.created'],
      });

      await t.owner().customers.create({ firstName: 'Late', primaryEmail: 'l@late.mn' });
      await t.close();
      await settle();
      expect(t.posted.paths).toEqual([]);

      await age(t.ids.org, 25);
      await openAndSettle();
      expect(await outcomeOf(id)).toEqual([
        'succeeded',
        ['before', 'succeeded', null],
        ['post', 'succeeded', null],
        ['mail', 'skipped', MISSED],
        ['after', 'succeeded', null],
      ]);
      expect(emailsTo('l@late.mn')).toEqual([]);
      // Other systems get theirs, however late.
      expect(t.posted.paths.toSorted()).toEqual(['/Late', '/hook']);
      await t.owner().webhooks.remove({ id: webhook.id });
    });
  });

  describe('messages', () => {
    it('sends a waiting email within a day, and logs why not after it', async () => {
      const send = (to: string) => t.hr().emails.send({ to: [to], subject: 'Hi', body: 'Hello' });
      const logged = async (search: string) => (await t.owner().emails.deliveries({ search })).data;

      await send('soon@wait.mn');
      await t.close();
      await settle();
      expect(emailsTo('soon@wait.mn')).toEqual([]);
      await t.open();
      await settle();
      expect(await logged('soon@wait.mn')).toMatchObject([{ status: 'sent' }]);

      await send('late@wait.mn');
      await t.close();
      await age(t.ids.org, 25);
      await t.open();
      await settle();
      expect(await logged('late@wait.mn')).toMatchObject([{ status: 'failed', error: MISSED }]);
      expect(emailsTo('late@wait.mn')).toEqual([]);
    });

    it('stops a broadcast between two blocks, and sends the rest once', async () => {
      const { id } = await closedAfterFirstBlock('midway');

      await openAndSettle();
      expect(await t.owner().broadcasts.get({ id })).toMatchObject({
        status: 'sent',
        stats: { sent: PEOPLE },
      });

      const sent = loggedEmails.map(({ to }) => to).filter((to) => to.endsWith('@midway.mn'));

      expect(sent).toHaveLength(PEOPLE);
      expect(new Set(sent).size).toBe(PEOPLE);
    });

    it('ends one that is more than a day late, and its report says why', async () => {
      const { id, sent } = await closedAfterFirstBlock('expired');

      await age(t.ids.org, 25);
      await openAndSettle();
      expect(await t.owner().broadcasts.get({ id })).toMatchObject({
        status: 'failed',
        error: MISSED,
        stats: { sent },
      });
      expect(await copiesAt(id, 'skipped')).toBe(PEOPLE - sent);
      expect(loggedEmails.filter(({ to }) => to.endsWith('@expired.mn'))).toHaveLength(sent);
    });
  });

  describe('AI', () => {
    it('stops an AI step in the middle of its answer, and asks again once open', async () => {
      const { userId } = await teamAgent(t.owner(), 'Reporter');
      const asked = closeWhileItWrites(model, t.close);

      const id = await t.active('Weekly', {
        trigger: { kind: 'manual' },
        steps: [{ id: 'ai', type: 'ai', agentId: userId, goal: 'Count the customers' }],
      });

      await t.owner().automations.start({ id });

      const began = Date.now();

      await settle();
      // The whole answer would take 12 seconds.
      expect(Date.now() - began).toBeLessThan(6000);
      expect(asked.times).toBe(1);

      await openAndSettle();

      const { run, steps } = await t.onlyRun(id);

      expect(run.status).toBe('succeeded');
      expect(steps.at(-1)?.output).toMatchObject({ answer: 'Twelve customers.' });
      expect(asked.times).toBe(2);
    });

    it('stops a chat’s reply, and gives it once open', async () => {
      const asked = closeWhileItWrites(model, t.close);
      const { threadId } = await t.owner().assistant.send({ message: userMessage('How many?') });

      const leases = async () => {
        const { rows } = await adminDb().execute(sql`
          select 1 from core_agent_durable_metadata
          where org_id = ${t.ids.org} and lease_owner is not null and lease_until > now()
        `);

        return rows.length;
      };

      await expect.poll(() => asked.times).toBe(1);
      // Its lease is given back long before the answer ends: no server writes on, none takes it up.
      await expect.poll(leases).toBe(0);
      expect(await recoverAgents()).toEqual([]);
      expect(asked.times).toBe(1);

      await t.open();
      await recoverAgents();
      expect(textOf(await follow(t.owner(), threadId))).toBe('Twelve customers.');
    });
  });
});
