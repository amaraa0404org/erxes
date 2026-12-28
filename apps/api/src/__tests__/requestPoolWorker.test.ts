import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { userMessage } from './assistantChat';
import { adminDb, useTestDatabase } from './db';
import { connectProvider, firstWords } from './fakeModel';
import { TEST_RUNTIME_ROLE } from './globalSetup';
import { useTwoOrgs } from './support';
import { useWorkers, WORKER_MODEL_KEY } from './workers';

/** How long the model takes for a title: the request that asks for it is answered long before. */
const TITLE_MS = 1500;

/** The connections of requests: only they log in as the runtime role, as through Hyperdrive. */
const ofRequests = async () => {
  const { rows } = await adminDb().execute<{ pid: number }>(sql`
    select pid from pg_stat_activity
    where datname = current_database() and usename = ${TEST_RUNTIME_ROLE}
  `);

  return rows.map(({ pid }) => pid);
};

const noneLeft = () => vi.waitFor(async () => expect(await ofRequests()).toEqual([]));

describe('the connections of a request on Cloudflare Workers', () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const { owner, model } = useWorkers(t);

  beforeAll(() => connectProvider(owner(), WORKER_MODEL_KEY));

  it('stay for the work after its answer, and end with it', async () => {
    await noneLeft();
    model().script(() => ({ text: 'Hello.' }));
    model().titles(firstWords, TITLE_MS);

    const { threadId } = await owner().assistant.send({
      model: 'kimi-k3',
      message: userMessage('Plan the week'),
    });

    // Long after the answer closed, while the model still thinks of a title.
    await new Promise((resolve) => setTimeout(resolve, TITLE_MS / 2));
    expect(await ofRequests()).not.toEqual([]);

    await vi.waitFor(
      async () => {
        const { rows } = await adminDb().execute<{ title: string | null }>(
          sql`select title from core_assistant_threads where id = ${threadId}`,
        );

        expect(rows[0]?.title).toBe('Plan the week');
      },
      { timeout: 10_000 },
    );
    await noneLeft();
  });

  it('end once each of many requests is answered', async () => {
    await Promise.all(Array.from({ length: 10 }, () => owner().customers.list({})));
    await vi.waitFor(async () => expect(await ofRequests()).toEqual([]));
  });
});
