import { setTimeout as sleep } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import { afterEach, beforeAll, expect, vi } from 'vite-plus/test';
import { adminDb, useTestDatabase } from './db';
import { openStream } from './liveStream';
import { useTwoOrgs } from './support';
import { useWorkers } from './workers';

export const SOON = { timeout: 15_000, interval: 200 };

/** Longer than the margin for servers' clocks. */
export const MARGIN_MS = 2500;

/** Two organisations in Workers, whose browsers listen in their rooms (`erxes-live`). */
export const useLiveRooms = () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const workers = useWorkers(t);
  const { worker, owner, room, doorbell } = workers;

  const url = () => worker.url('/core/v1/stream');

  const headers = async (user = t.ids.member, org = t.ids.org) =>
    worker.headers(await t.token(user, org));

  const doorbellRuns = () =>
    vi.waitFor(async () => expect(await doorbell()).toMatchObject({ running: true }), SOON);

  beforeAll(async () => {
    await doorbellRuns();
    // Until then a browser may know more than the doorbell has heard.
    await sleep(MARGIN_MS);
  });

  afterEach(async () => {
    await adminDb().execute(sql`delete from core_entitlements`);
  });

  return {
    ...workers,
    t,
    url,
    headers,
    doorbellRuns,
    /** Opens a member's stream in the first organisation. */
    listen: async (known: Record<string, string> = {}, user = t.ids.member) => {
      const query = new URLSearchParams(known).toString();
      const stream = await openStream(`${url()}?${query}`, await headers(user));

      expect(stream.status).toBe(101);

      return stream;
    },
    /** Asks the first organisation's room what `./live.entry.ts` answers. */
    ask: (...[what, ahead]: [Parameters<typeof room>[1], number?]) =>
      room(`org:${t.ids.org}`, what, ahead),
    /** Changes something there, and answers the topic its streams hear. */
    newCustomer: async (firstName: string) => {
      const { id } = await owner().customers.create({ firstName });

      return `timeline:customer:${id}`;
    },
  };
};
