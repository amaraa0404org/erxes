import { entitlements, schema, withSystem } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { queue } from '~/modules/jobs/jobs';
import { follow, liveText, textOf, userMessage } from './assistantChat';
import { connections } from './connections';
import { adminDb, useTestDatabase } from './db';
import { connectProvider, userTextOf } from './fakeModel';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { type CoreClient, useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

/** An answer that takes about 6 seconds to write. */
const LONG = Array.from({ length: 60 }, (_, index) => `w${index} `).join('');

const SOON = { timeout: 20_000, interval: 200 };

/** Longer than the minute a conversation stays open once nothing uses it. */
const ONCE_IDLE = { timeout: 90_000, interval: 500 };

const { agentDurableMetadata: metadata } = schema;

const RUNTIME = sql.identifier(TEST_RUNTIME_ROLE);

const send = async (api: CoreClient, text: string) =>
  (await api.assistant.send({ model: 'kimi-k3', message: userMessage(text) })).threadId;

/** Each conversation of an agent in an object of its own, in Cloudflare's own runtime. */
describe('the objects of agents’ conversations', { timeout: 150_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();

  const { owner, other, model, agents, nextAlarm, doorbell, doorbellFault, tellAgent } =
    useWorkers(t);

  /** Nothing is left of them but what Postgres keeps. */
  const nothingOpen = async (wait: typeof SOON) => {
    await vi.waitFor(async () => {
      expect(await connections('erxes-agent')).toBe(0);
      expect(await doorbell()).toMatchObject({ agents: 0 });
    }, wait);
  };

  beforeAll(() =>
    Promise.all([
      connectProvider(owner(), WORKER_MODEL_KEY),
      connectProvider(other(), WORKER_MODEL_KEY),
    ]),
  );

  const closing = () => [{ o: t.ids.org, k: 'standing' as const }];

  const suspend = () =>
    adminDb().insert(entitlements).values({ orgId: t.ids.org, orgStatus: 'suspended' });

  /** An answer that is being written, and the conversation it is in. */
  const writing = async () => {
    model().script(() => ({ text: LONG, delayMs: 1000 }));

    const threadId = await send(owner(), 'Go');

    await follow(owner(), threadId, (view) => liveText(view).includes('w2'));

    return { orgId: t.ids.org, storageKey: `assistant:${threadId}` };
  };

  afterEach(async () => {
    await adminDb().execute(sql`grant select on ${entitlements} to ${RUNTIME}`);
    await doorbellFault('answers');
    await adminDb().delete(entitlements).where(eq(entitlements.orgId, t.ids.org));
  });

  it('answer two organisations at once, and sleep with no connection once nobody uses them', async () => {
    model().script((request) => ({ text: `${LONG}${userTextOf(request)}`, delayMs: 50 }));

    const asked = await Promise.all(
      [owner(), other()].flatMap((api) =>
        Array.from({ length: 4 }, async (_, index) => {
          const text = `Question ${index}`;

          return { api, text, threadId: await send(api, text) };
        }),
      ),
    );

    const watching = asked.map(({ api, text, threadId }) =>
      follow(api, threadId, (view) => textOf(view).endsWith(text)),
    );

    // The requests that follow them go on for as long as they do, and hold no connection.
    await vi.waitFor(async () => {
      expect(await doorbell()).toMatchObject({ agents: asked.length });
      expect(await connections('erxes-core')).toBe(0);
    }, SOON);

    const views = await Promise.all(watching);

    expect(views.map(textOf)).toEqual(asked.map(({ text }) => `${LONG}${text}`));

    const open = asked.map(({ api, threadId }, index) => ({
      orgId: index < asked.length / 2 ? t.ids.org : t.ids.otherOrg,
      storageKey: `assistant:${threadId}`,
      api,
    }));

    expect(await agents()).toEqual(
      expect.arrayContaining(open.map(({ orgId, storageKey }) => `${orgId}:${storageKey}`)),
    );

    await nothingOpen(ONCE_IDLE);
    expect(await Promise.all(open.map(nextAlarm))).toEqual(open.map(() => null));

    // To stop one that sleeps wakes nothing.
    const [first] = asked;

    await first?.api.assistant.stopThread({ id: first.threadId });
    expect(await connections('erxes-agent')).toBe(0);
    expect(await Promise.all(open.map(nextAlarm))).toEqual(open.map(() => null));
  });

  it('end at once when their workspace closes, and go on when it opens', async () => {
    let times = 0;

    model().script(() => {
      times += 1;

      return times === 1 ? { text: LONG, delayMs: 200 } : { text: 'Open again.' };
    });

    const threadId = await send(owner(), 'Go');

    await follow(owner(), threadId, (view) => liveText(view).includes('w5'));
    await vi.waitFor(async () => expect(await doorbell()).toMatchObject({ agents: 1 }), SOON);
    await adminDb().insert(entitlements).values({ orgId: t.ids.org, orgStatus: 'suspended' });
    await nothingOpen(SOON);

    await adminDb().delete(entitlements).where(eq(entitlements.orgId, t.ids.org));
    await queue().send('agents.recover', {});

    const view = await vi.waitFor(
      () => follow(owner(), threadId, (seen) => textOf(seen) === 'Open again.'),
      SOON,
    );

    expect(textOf(view)).toBe('Open again.');
    expect(times).toBe(2);
    await nothingOpen(ONCE_IDLE);
  });

  it('say that they closed, told that their workspace did, only once they have', async () => {
    // The doorbell knows of none that opens now: only the test tells it.
    await doorbellFault('fails');

    const conversation = await writing();

    expect(await tellAgent(conversation, closing())).toEqual({ active: 1 });
    await suspend();
    expect(await tellAgent(conversation, closing())).toEqual({ active: 0 });

    const [lease] = await withSystem('test: who holds it', (tx) =>
      tx
        .select({ owner: metadata.leaseOwner })
        .from(metadata)
        .where(eq(metadata.storageKey, conversation.storageKey)),
    );

    expect(lease).toEqual({ owner: null });
  });

  it('are told again when they could not look whether it closed', async () => {
    const conversation = await writing();

    await vi.waitFor(async () => expect(await doorbell()).toMatchObject({ agents: 1 }), SOON);
    await adminDb().execute(sql`revoke select on ${entitlements} from ${RUNTIME}`);
    await suspend();
    expect(await tellAgent(conversation, closing())).toBeNull();
    expect(await doorbell()).toMatchObject({ agents: 1 });

    await adminDb().execute(sql`grant select on ${entitlements} to ${RUNTIME}`);
    // By the doorbell alone: nobody announces it anew.
    await nothingOpen(SOON);
  });
});
