import { entitlements } from '@erxes/core-db';
import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { queue } from '~/modules/jobs/jobs';
import { follow, liveText, textOf, userMessage } from './assistantChat';
import { connections } from './connections';
import { adminDb, useTestDatabase } from './db';
import { connectProvider, userTextOf } from './fakeModel';
import { type CoreClient, useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

/** An answer that takes about 6 seconds to write. */
const LONG = Array.from({ length: 60 }, (_, index) => `w${index} `).join('');

const SOON = { timeout: 20_000, interval: 200 };

/** Longer than the minute a conversation stays open once nothing uses it. */
const ONCE_IDLE = { timeout: 90_000, interval: 500 };

const send = async (api: CoreClient, text: string) =>
  (await api.assistant.send({ model: 'kimi-k3', message: userMessage(text) })).threadId;

/** Each conversation of an agent in an object of its own, in Cloudflare's own runtime. */
describe('the objects of agents’ conversations', { timeout: 150_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, other, model, agents, nextAlarm, doorbell } = useWorkers(t);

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
  });
});
