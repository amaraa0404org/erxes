import { chatCallPeople, chatCalls, newId, users } from '@erxes/core-db';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { config } from '~/config';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { opens, useLiveKit } from './liveKit';
import { makeDue, settle } from './settle';
import { useTwoOrgs } from './support';

const TWO_MINUTES_AGO = sql`now() - interval '2 minutes'`;

/** Two minutes go by for a call; `silent` people sent no sign of life meanwhile. */
const passTime = async (callId: string, silent: string[]) => {
  await adminDb()
    .update(chatCalls)
    .set({ createdAt: TWO_MINUTES_AGO })
    .where(eq(chatCalls.id, callId));
  await adminDb()
    .update(chatCallPeople)
    .set({ seenAt: TWO_MINUTES_AGO })
    .where(and(eq(chatCallPeople.callId, callId), inArray(chatCallPeople.userId, silent)));

  await makeDue();
  await settle();
};

describe('voice and video calls in chat', () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const kit = useLiveKit();
  const third = newId();
  const thirdMember = () => t.client({ user: third, org: t.ids.org });

  beforeAll(async () => {
    await adminDb().insert(users).values({
      id: third,
      orgId: t.ids.org,
      email: 'third@acme.mn',
      fullName: 'Third Person',
      role: 'member',
      status: 'active',
    });
  });

  const direct = async () => (await t.owner().chat.openDirect({ userIds: [t.ids.member] })).id;

  const newGroup = async () =>
    (await t.owner().chat.createGroup({ name: 'Team', userIds: [t.ids.member, third] })).id;

  const lastLine = async (channelId: string) =>
    (await t.owner().chatMessages.list({ channelId })).data[0];

  const missedNotices = async (client: ReturnType<typeof t.member>, channelId: string) =>
    (await client.notifications.list({})).data.filter(
      (item) => item.kind === 'core.chat.missed_call' && item.link === `/chat/${channelId}`,
    );

  it('rings the other person, connects both, and leaves how long they talked', async () => {
    const channelId = await direct();
    const started = await t.owner().chatCalls.start({ channelId, kind: 'voice' });

    expect(started.call).toMatchObject({
      channelId,
      kind: 'voice',
      startedBy: t.ids.owner,
      answeredAt: null,
    });
    expect(started.url).toBe(config.chat.calls.url);
    expect(await opens(started.token)).toMatchObject({
      iss: 'test-key',
      sub: t.ids.owner,
      video: { room: kit.opened[0], roomJoin: true, canPublishSources: ['microphone'] },
    });

    const ringing = await t.member().chatCalls.live();

    expect(ringing.enabled).toBe(true);
    expect(ringing.data[0]?.people.find((person) => person.id === t.ids.member)?.state).toBe(
      'ringing',
    );
    expect((await thirdMember().chatCalls.live()).data).toEqual([]);
    expect((await t.other().chatCalls.live()).data).toEqual([]);

    const answered = await t.member().chatCalls.join({ id: started.call.id });

    expect(await opens(answered.token)).toMatchObject({
      sub: t.ids.member,
      video: { room: kit.opened[0] },
    });
    expect(answered.call.answeredAt).not.toBeNull();

    await t.member().chatCalls.seen({ id: started.call.id, delayMs: 42, lostPercent: 0.5 });
    await t.member().chatCalls.leave({ id: started.call.id });
    await settle();

    expect((await t.owner().chatCalls.live()).data).toEqual([]);
    expect(await lastLine(channelId)).toMatchObject({
      kind: 'system',
      userId: t.ids.owner,
      body: 'call voice 1',
    });
    expect(kit.closed).toEqual([kit.opened[0]]);
    await expect(t.owner().chatCalls.seen({ id: started.call.id })).rejects.toMatchObject({
      status: 409,
      code: 'CALL_ENDED',
    });
    await expect(t.owner().chatCalls.join({ id: started.call.id })).rejects.toMatchObject({
      code: 'CALL_ENDED',
    });
  });

  it('ends on a decline without calling it missed', async () => {
    const channelId = await direct();
    const { call } = await t.owner().chatCalls.start({ channelId, kind: 'video' });

    await t.member().chatCalls.decline({ id: call.id });

    expect((await t.owner().chatCalls.live()).data).toEqual([]);
    expect(await lastLine(channelId)).toMatchObject({ body: 'call video missed' });
    expect(await missedNotices(t.member(), channelId)).toEqual([]);
  });

  it('tells who missed a call, when it rang out or its starter gave up', async () => {
    const channelId = await direct();
    const rangOut = await t.owner().chatCalls.start({ channelId, kind: 'voice' });

    await passTime(rangOut.call.id, []);

    expect((await t.owner().chatCalls.live()).data).toEqual([]);
    expect(await missedNotices(t.member(), channelId)).toHaveLength(1);

    const gaveUp = await t.owner().chatCalls.start({ channelId, kind: 'voice' });

    await t.owner().chatCalls.leave({ id: gaveUp.call.id });

    expect(await missedNotices(t.member(), channelId)).toHaveLength(2);
    expect(await missedNotices(t.owner(), channelId)).toEqual([]);
  });

  it('keeps one call per conversation, and a group’s goes on while two are in it', async () => {
    const channelId = await newGroup();
    const first = await t.owner().chatCalls.start({ channelId, kind: 'video' });
    const second = await t.member().chatCalls.start({ channelId, kind: 'voice' });

    expect(second.call).toMatchObject({ id: first.call.id, kind: 'video' });
    expect(await opens(second.token)).toMatchObject({
      video: { canPublishSources: ['microphone', 'camera', 'screen_share', 'screen_share_audio'] },
    });

    await thirdMember().chatCalls.join({ id: first.call.id });
    await t.owner().chatCalls.leave({ id: first.call.id });

    expect((await t.owner().chatCalls.live()).data).toMatchObject([{ id: first.call.id }]);

    await t.owner().chatCalls.join({ id: first.call.id });
    await passTime(first.call.id, [t.ids.owner]);

    const [live] = (await t.member().chatCalls.live()).data;

    expect(live?.people.find((person) => person.id === t.ids.owner)?.state).toBe('left');

    await passTime(first.call.id, [t.ids.member]);

    expect((await thirdMember().chatCalls.live()).data).toEqual([]);
  });

  it('ends a call a closed workspace was in where it broke off, not when it opens', async () => {
    const channelId = await direct();
    const { call } = await t.owner().chatCalls.start({ channelId, kind: 'voice' });

    await t.member().chatCalls.join({ id: call.id });
    await allWorkspaces.setStatus(t.ids.org, 'suspended', { reason: 'Unpaid' });
    await adminDb().execute(sql`
      update core_chat_calls set created_at = now() - interval '3 days 5 minutes',
        answered_at = now() - interval '3 days 5 minutes' where id = ${call.id}`);
    await adminDb().execute(sql`
      update core_chat_call_people set seen_at = now() - interval '3 days' where call_id = ${call.id}`);
    await allWorkspaces.setStatus(t.ids.org, 'active');
    await makeDue();
    await settle();

    expect((await t.owner().chatCalls.live()).data).toEqual([]);
    expect(await lastLine(channelId)).toMatchObject({ body: 'call voice 300' });
  });

  it('refuses calls in channels, by outsiders, and while LiveKit is down', async () => {
    const channelId = await direct();

    const channel = await t.owner().chat.create({ name: 'calls-room', visibility: 'public' });

    await expect(
      t.owner().chatCalls.start({ channelId: channel.id, kind: 'voice' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(thirdMember().chatCalls.start({ channelId, kind: 'voice' })).rejects.toMatchObject(
      { status: 404 },
    );

    const { call } = await t.owner().chatCalls.start({ channelId, kind: 'voice' });

    await expect(thirdMember().chatCalls.join({ id: call.id })).rejects.toMatchObject({
      status: 404,
    });
    await expect(t.other().chatCalls.join({ id: call.id })).rejects.toMatchObject({ status: 404 });
    await t.owner().chatCalls.leave({ id: call.id });

    kit.state.down = true;

    await expect(t.owner().chatCalls.start({ channelId, kind: 'voice' })).rejects.toMatchObject({
      status: 502,
      code: 'CALL_FAILED',
    });

    kit.state.down = false;

    expect((await t.member().chatCalls.live()).data).toEqual([]);
  });

  it('says so where the server has no calls set up', async () => {
    const channelId = await direct();

    config.chat.calls.apiKey = undefined;

    expect(await t.owner().chatCalls.live()).toEqual({ enabled: false, data: [] });
    await expect(t.owner().chatCalls.start({ channelId, kind: 'voice' })).rejects.toMatchObject({
      status: 409,
      code: 'CALLS_OFF',
    });

    config.chat.calls.apiKey = 'test-key';
  });
});
