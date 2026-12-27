import { users } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { chat, userMessage } from './assistantChat';
import { adminDb, useTestDatabase } from './db';
import { connectProvider, fakeModel, type Script, userTextOf } from './fakeModel';
import { settle } from './settle';
import { useTwoOrgs } from './support';
import { teamAgent } from './teamAgent';

const KEY = 'fake-kimi-key-for-tests-0117';

const PAUSED = { status: 409, code: 'AGENT_PAUSED' };

const asksFirst: Script = (request) =>
  userTextOf(request).includes(' answered "')
    ? { tool: 'finishWork', input: { outcome: 'done', summary: 'Price set.' } }
    : { tool: 'askTeam', input: { text: 'Which price?', options: ['Old', 'New'] } };

describe('a paused agent', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  let model: Awaited<ReturnType<typeof fakeModel>>;
  let agent: Awaited<ReturnType<typeof teamAgent>>;

  beforeAll(async () => {
    model = await fakeModel(KEY);
    Object.assign(config.assistant.endpoints, { kimi: model.url });
    await connectProvider(t.owner(), KEY);
    await t.client(await t.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '1',
      scopes: ['activities:write', 'events:write'],
      timelines: [{ type: 'hr.employee', label: 'Employee' }],
    });
    agent = await teamAgent(t.owner(), 'Ops desk');
  });

  afterAll(() => model.close());

  const pause = (paused: boolean) => t.owner().agents.update({ id: agent.id, paused });

  const workOn = async (recordId: string) => {
    const work = await t.owner().assistantWorks.get({ recordType: 'hr.employee', recordId });

    if (!work) throw new Error(`no work on ${recordId}`);

    return work;
  };

  const assign = async (recordId: string) => {
    await t.hr().events.publish({
      events: [
        {
          type: 'hr.employee.assigned',
          entityType: 'hr.employee',
          entityId: recordId,
          actorUserId: t.ids.owner,
          notify: { userIds: [agent.userId], title: 'Onboard Bat', assigns: true },
        },
      ],
    });
    await settle();
  };

  it('starts active, and only who manages agents pauses it', async () => {
    expect(await t.owner().agents.get({ id: agent.id })).toMatchObject({ paused: false });
    await expect(t.member().agents.update({ id: agent.id, paused: true })).rejects.toMatchObject({
      status: 403,
    });
    await expect(t.other().agents.update({ id: agent.id, paused: true })).rejects.toMatchObject({
      status: 404,
    });
  });

  it('answers no chat, trial or workflow while paused, and all of them after', async () => {
    model.script(() => ({ text: 'All fine.' }));

    const flow = await t.owner().automations.create({
      name: 'Daily check',
      definition: {
        trigger: { kind: 'manual' },
        steps: [{ id: 'ai', type: 'ai', agentId: agent.userId, goal: 'Check.' }],
      },
    });

    await t.owner().automations.activate({ id: flow.id });

    const everyWay = () => [
      () => chat(t.owner(), { actsAs: agent.userId, message: userMessage('How is it?') }),
      () => t.owner().agents.try({ id: agent.id, text: 'How is it?', restart: true }),
      () => t.owner().automations.start({ id: flow.id }),
      () => t.owner().automations.start({ id: flow.id, test: true }),
    ];

    await expect(pause(true)).resolves.toMatchObject({ paused: true });

    const asked = model.chats().length;

    for (const way of everyWay()) await expect(way()).rejects.toMatchObject(PAUSED);

    await settle();
    expect(model.chats()).toHaveLength(asked);
    // It stays on the team, so nothing else about it changes.
    expect(await t.owner().agents.get({ id: agent.id })).toMatchObject({
      inTeam: true,
      userId: agent.userId,
    });

    await pause(false);

    for (const way of everyWay()) await expect(way()).resolves.toBeDefined();

    await settle();
  });

  it('ends a workflow that starts by itself without calling it a failure', async () => {
    const { id } = await t.owner().automations.create({
      name: 'On a new customer',
      definition: {
        trigger: { kind: 'event', event: 'core.customer.created' },
        steps: [{ id: 'ai', type: 'ai', agentId: agent.userId, goal: 'Greet.' }],
      },
    });

    await t.owner().automations.activate({ id });
    await pause(true);
    await t.owner().customers.create({ firstName: 'Bold' });
    await settle();
    await pause(false);

    const { data } = await t.owner().automations.runs({ id, limit: 10 });

    expect(data).toMatchObject([{ status: 'cancelled', error: 'Ops desk is paused' }]);
    expect(
      (await t.owner().notifications.list({})).data.filter(({ entityId }) => entityId === id),
    ).toEqual([]);

    await t.owner().automations.pause({ id });
  });

  it('says in team chat that it is paused', async () => {
    const channel = await t.owner().chat.create({ name: 'ops', memberIds: [agent.userId] });

    await pause(true);
    await t.owner().chatMessages.send({
      channelId: channel.id,
      body: '@Ops desk status?',
      mentions: [agent.userId],
    });
    await settle();
    await pause(false);

    const { data } = await t.owner().chatMessages.list({ channelId: channel.id });

    expect(data[0]).toMatchObject({ userId: agent.userId, body: "I'm paused right now." });
  });

  it("takes an answer in the member's own words, but not while paused", async () => {
    model.script(asksFirst);
    await assign('emp-1');

    const { id } = await workOn('emp-1');

    await pause(true);
    await expect(t.owner().assistantWorks.answer({ id, option: 'New' })).rejects.toMatchObject(
      PAUSED,
    );
    expect(await workOn('emp-1')).toMatchObject({ status: 'needs_you' });
    await pause(false);

    await expect(t.owner().assistantWorks.answer({ id, text: '   ' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await t.owner().assistantWorks.answer({ id, text: 'The one from May' });
    await settle();

    expect(JSON.stringify(model.chats().at(-1)?.messages)).toContain(
      'answered \\"Which price?\\": The one from May',
    );
    expect(await workOn('emp-1')).toMatchObject({ status: 'done', result: 'Price set.' });
  });

  it('tries a work again as a new one, for who asks, once it is no longer paused', async () => {
    model.script(() => ({
      tool: 'finishWork',
      input: { outcome: 'not_done', summary: 'The shop is closed.' },
    }));
    await assign('emp-2');

    const first = await workOn('emp-2');

    expect(first).toMatchObject({ status: 'blocked' });

    await pause(true);
    await expect(t.owner().assistantWorks.retry({ id: first.id })).rejects.toMatchObject(PAUSED);
    await pause(false);
    await expect(t.other().assistantWorks.retry({ id: first.id })).rejects.toMatchObject({
      status: 404,
    });

    model.script(() => ({
      tool: 'finishWork',
      input: { outcome: 'done', summary: 'Open again.' },
    }));

    const again = await t.member().assistantWorks.retry({ id: first.id });

    expect(again).toMatchObject({ status: 'working', askedBy: t.ids.member, recordId: 'emp-2' });
    expect(again.id).not.toBe(first.id);
    await expect(t.owner().assistantWorks.retry({ id: first.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await settle();

    const second = await workOn('emp-2');

    expect(second).toMatchObject({ id: again.id, status: 'done' });
    await expect(t.owner().assistantWorks.retry({ id: second.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });
});

describe('a customer agent a manager sets up', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  let model: Awaited<ReturnType<typeof fakeModel>>;

  beforeAll(async () => {
    model = await fakeModel(KEY);
    Object.assign(config.assistant.endpoints, { kimi: model.url });
    await connectProvider(t.owner(), KEY);
    await adminDb().update(users).set({ role: 'admin' }).where(eq(users.id, t.ids.member));
  });

  afterAll(() => model.close());

  const greeter = () =>
    t.member().agents.create({
      name: 'Greeter',
      instructions: 'Greet people.',
      access: { areas: { products: 'read' } },
    });

  it('stops answering a trial when told to, and answers the next message', async () => {
    const { id } = await greeter();

    model.script(() => ({ text: 'Too late.', delayMs: 20_000 }));

    const asked = model.chats().length;

    const stopOnceAsked = async () => {
      await expect.poll(() => model.chats().length, { timeout: 15_000 }).toBeGreaterThan(asked);

      return t.member().agents.stopTry({ id });
    };

    const [ended] = await Promise.allSettled([
      t.member().agents.try({ id, text: 'Hi', restart: true }),
      stopOnceAsked(),
    ]);

    expect(ended).toMatchObject({ status: 'rejected', reason: { code: 'AGENT_RUN_FAILED' } });
    await expect(t.other().agents.stopTry({ id })).rejects.toMatchObject({ status: 404 });

    model.script(() => ({ text: 'Hello!' }));
    await expect(t.member().agents.try({ id, text: 'Hi again' })).resolves.toMatchObject({
      answer: 'Hello!',
    });
  });

  it("lets an owner change its key, but never a member's own key", async () => {
    const { keyId } = await greeter();
    const rules = { kind: 'regular', pluginAccess: {}, actions: {}, ownRecords: false } as const;
    const limits = { unitIds: [], tagIds: [], allowedIps: [] };
    const contacts = { areas: { contacts: 'read' }, ...rules, ...limits } as const;

    if (!keyId) throw new Error('Missing customer key');

    await expect(
      t.owner().apiKeys.update({ id: keyId, name: 'Greeter', ...contacts }),
    ).resolves.toMatchObject({ areas: { contacts: 'read' }, userId: t.ids.member });

    const { apiKey } = await t
      .member()
      .apiKeys.create({ name: 'Mine', ...contacts, lifetimeDays: 30 });

    await expect(
      t.owner().apiKeys.update({ id: apiKey.id, name: 'Taken', ...contacts }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
