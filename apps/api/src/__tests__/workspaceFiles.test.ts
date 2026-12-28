import { files, newId, organizations } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { setStorage, storage } from '~/modules/files/storage';
import { createOrganization } from '~/modules/organizations/organizations.service';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { adminDb, useTestDatabase } from './db';
import { makeDue, settleOnly } from './settle';

const QUEUE = 'saas.workspace.delete';

/** The jobs that delete the workspace, as they were added. */
const jobsOf = async (orgId: string) => {
  const { rows } = await adminDb().execute<{
    state: string;
    tries: number;
    late: boolean;
    hours: number;
  }>(sql`
    select state::text, retry_count as tries, (data -> 'payload' ->> 'late')::boolean as late,
      round(extract(epoch from start_after - now()) / 3600)::int as hours
    from core_queue.job where name = ${QUEUE} and data ->> 'orgId' = ${orgId} order by created_on
  `);

  return rows;
};

const isThere = async (orgId: string) =>
  (await adminDb().select().from(organizations).where(eq(organizations.id, orgId))).length > 0;

/** A workspace with this many stored files, whose storage only notes what it is asked to remove. */
const workspaceWith = async (subdomain: string, count: number) => {
  const owner = { email: `o@${subdomain}.mn` };
  const orgId = (await createOrganization({ subdomain, name: subdomain, owner })).organization.id;
  const keys = Array.from({ length: count }, (_, index) => `${orgId}/${index}`);

  await adminDb()
    .insert(files)
    .values(
      keys.map((key) => ({
        id: newId(),
        orgId,
        key,
        name: 'notes.txt',
        contentType: 'text/plain',
        size: 1,
        status: 'ready' as const,
        actorType: 'system' as const,
      })),
    );

  const removed: string[] = [];
  /** Its jobs while the last file went: the ones that ended go with its rows. */
  const jobs: Awaited<ReturnType<typeof jobsOf>> = [];
  const broken = new Set<string>();

  setStorage({
    ...storage(),
    remove: async (key) => {
      if (broken.has(key)) throw new Error('the storage is down');

      removed.push(key);

      if (removed.length === count) jobs.push(...(await jobsOf(orgId)));
    },
  });

  return { orgId, keys, removed, jobs, broken };
};

describe('the stored files of a deleted workspace', { timeout: 120_000 }, () => {
  useTestDatabase();
  afterEach(() => setStorage(null));

  it('go in as many jobs as they need, and then its rows', async () => {
    const { orgId, keys, removed, jobs } = await workspaceWith('many', 4_300);

    await allWorkspaces.remove(orgId, { now: true });
    await settleOnly([QUEUE]);

    expect(removed.toSorted()).toEqual(keys.toSorted());
    expect(await isThere(orgId)).toBe(false);

    // Each ended well and left the rest to the next.
    expect(jobs.length).toBeGreaterThanOrEqual(3);
    expect(jobs.pop()).toMatchObject({ state: 'active', tries: 0, late: false });
    expect(jobs.every(({ state, tries, late }) => state === 'completed' && !tries && !late)).toBe(
      true,
    );
    // It looks for rows written since once more, a day later.
    expect((await jobsOf(orgId)).at(-1)).toMatchObject({ state: 'created', late: true, hours: 24 });

    await makeDue();
    await settleOnly([QUEUE]);
    expect((await jobsOf(orgId)).map(({ state }) => state)).not.toContain('created');
  });

  it('are tried again later once only those are left that can’t be deleted', async () => {
    const { orgId, keys, removed, broken } = await workspaceWith('stuck', 5);

    broken.add(`${orgId}/2`);
    await allWorkspaces.remove(orgId, { now: true });
    await settleOnly([QUEUE]);

    expect(removed).toHaveLength(4);
    expect(await isThere(orgId)).toBe(true);
    expect((await jobsOf(orgId)).at(-1)).toMatchObject({ state: 'retry', late: false });

    broken.clear();
    await makeDue();
    await settleOnly([QUEUE]);
    expect(removed.toSorted()).toEqual(keys.toSorted());
    expect(await isThere(orgId)).toBe(false);
  });
});
