import { closeDb, configureDb, entitlements, runMigrations, withOrg } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { lateSince } from '~/lib/lateness';
import { defineJob, WorkspaceClosed } from '~/modules/jobs/jobs';
import { JOBS } from '~/modules/jobs/registry';
import { addQueues, stopJobs } from '~/modules/jobs/runner';
import { createOrganization } from '~/modules/organizations/organizations.service';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';
import { makeDue, settle } from './settle';

const jobRow = async (id: string | null) => {
  const { rows } = await adminDb().execute<{
    state: string;
    blocked: boolean;
    tries: number;
    kept: boolean;
  }>(sql`
    select state::text, blocked, retry_count as tries, keep_until > now() + interval '90 years' as kept
    from core_queue.job where id = ${id}::uuid
  `);

  return rows[0];
};

const standing = (orgId: string, orgStatus: 'active' | 'suspended') =>
  withOrg(orgId, (tx) =>
    tx
      .insert(entitlements)
      .values({ orgId, orgStatus })
      .onConflictDoUpdate({ target: entitlements.orgId, set: { orgStatus } }),
  );

const made = async (subdomain: string) => {
  const owner = { email: `o@${subdomain}.mn` };

  return (await createOrganization({ subdomain, name: subdomain, owner })).organization.id;
};

const triggers = async () => {
  const { rows } = await adminDb().execute<{ name: string }>(sql`
    select tgname as name from pg_trigger
    where tgrelid = 'core_queue.job'::regclass and tgname like 'core_hold_%' order by 1
  `);

  return rows.map(({ name }) => name);
};

/** The job was due this long ago. */
const age = (id: string | null, hours: number) =>
  adminDb().execute(sql`
    update core_queue.job set start_after = now() - make_interval(hours => ${hours})
    where id = ${id}::uuid
  `);

/** A queue of its own, with what ran on it and how late it was. */
const recorder = async (
  queue: string,
  options: { work?: (attempt: number) => Promise<void> } = {},
) => {
  const ran: { orgId: string; attempt: number; late: boolean }[] = [];

  const job = defineJob({
    queue,
    payload: z.object({}),
    retry: { attempts: 2, delay: 1 },
    handle: async ({ orgId, attempt }) => {
      ran.push({ orgId, attempt, late: lateSince() !== null });
      await options.work?.(attempt);
    },
  });

  await addQueues(job.queues, { schedule: false });

  const add = (id: string) => withOrg(id, (tx) => job.enqueue(tx, { orgId: id, payload: {} }));

  return { ran, add };
};

describe('the jobs of a closed workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  let orgId = '';
  let other = '';

  beforeAll(async () => {
    [orgId, other] = await Promise.all([made('acme'), made('globex')]);
  });

  it('holds what waits and what is added, and runs each once when it opens', async () => {
    const { ran, add } = await recorder('held.both');
    const before = await add(orgId);

    await standing(orgId, 'suspended');

    const during = await add(orgId);

    await add(other);
    await settle();

    expect(ran).toEqual([{ orgId: other, attempt: 1, late: false }]);

    for (const id of [before, during])
      expect(await jobRow(id)).toEqual({ state: 'created', blocked: true, tries: 0, kept: true });

    await standing(orgId, 'active');
    expect(await jobRow(before)).toMatchObject({ blocked: false, kept: false });
    await settle();
    expect(ran.filter((run) => run.orgId === orgId)).toEqual([
      { orgId, attempt: 1, late: false },
      { orgId, attempt: 1, late: false },
    ]);
  });

  it('starts none on a server that has not heard yet', async () => {
    const { ran, add } = await recorder('held.start');
    const id = await add(orgId);

    // As if the closing had missed the job: it is still free when a server asks for work.
    await standing(orgId, 'suspended');
    await adminDb().execute(sql`update core_queue.job set blocked = false where id = ${id}::uuid`);
    await settle();

    expect(ran).toEqual([]);
    expect(await jobRow(id)).toEqual({ state: 'created', blocked: true, tries: 0, kept: true });

    await standing(orgId, 'active');
    await settle();
    expect(ran).toHaveLength(1);
  });

  it('tells a job more than a day late, and only that one', async () => {
    const { ran, add } = await recorder('held.late');

    await standing(orgId, 'suspended');

    const [old, fresh] = [await add(orgId), await add(orgId)];

    await age(old, 25);
    await age(fresh, 23);
    await standing(orgId, 'active');
    await settle();
    expect(ran).toHaveLength(2);
    expect(ran.filter(({ late }) => late)).toHaveLength(1);
  });

  it('gives back the attempt of a job that failed or stopped while it was closed', async () => {
    let closes = true;

    const failing = await recorder('held.failing', {
      work: async () => {
        if (!closes) return;

        await standing(orgId, 'suspended');
        throw new Error('its AI reply was stopped');
      },
    });

    const id = await failing.add(orgId);

    await settle();
    expect(await jobRow(id)).toMatchObject({ state: 'retry', blocked: true, tries: 0 });

    closes = false;
    await standing(orgId, 'active');
    await makeDue();
    await settle();
    expect(failing.ran.map(({ attempt }) => attempt)).toEqual([1, 1]);
    expect(await jobRow(id)).toMatchObject({ state: 'completed' });
  });

  it('keeps one that was on its last attempt', async () => {
    let round = 0;

    const job = await recorder('held.last', {
      work: async () => {
        round += 1;

        if (round === 1) throw new Error('once');

        if (round === 2) {
          await standing(orgId, 'suspended');
          throw new WorkspaceClosed();
        }
      },
    });

    const id = await job.add(orgId);

    await settle();
    await makeDue();
    await settle();
    expect(await jobRow(id)).toMatchObject({ state: 'retry', blocked: true });

    await standing(orgId, 'active');
    await makeDue();
    await settle();
    expect(round).toBe(3);
    expect(await jobRow(id)).toMatchObject({ state: 'completed' });
  });

  it('closed, opened and closed at once, and closed twice: held once, run once', async () => {
    const { ran, add } = await recorder('held.flip');
    const id = await add(orgId);

    await standing(orgId, 'suspended');
    await standing(orgId, 'active');
    await standing(orgId, 'suspended');
    await standing(orgId, 'suspended');
    await settle();
    expect(ran).toEqual([]);

    await standing(orgId, 'active');
    await settle();
    expect(ran).toHaveLength(1);
    expect(await jobRow(id)).toMatchObject({ state: 'completed' });
  });

  it('holds every queue core has, but the ones that say why not', async () => {
    const open = JOBS.filter(({ whileClosed }) => whileClosed);
    const names = JOBS.filter(({ cron }) => !cron).map(({ name }) => name);

    // One more here is a decision: its definition says why it runs in a closed workspace, and
    // `core_runs_while_closed` lets it.
    expect(open.map(({ name }) => name).toSorted()).toEqual([
      'ebarimt.sync',
      'email.account',
      'payment.check',
      'saas.workspace.delete',
    ]);

    await standing(orgId, 'suspended');

    const { rows } = await adminDb().execute<{ name: string; blocked: boolean }>(sql`
      insert into core_queue.job (name, data, policy)
      select q.name,
        jsonb_build_object('orgId', ${orgId}::text, 'payload', '{}'::jsonb), q.policy
      from core_queue.queue q where q.name in (${sql.join(
        names.map((name) => sql`${name}`),
        sql`, `,
      )})
      returning name, blocked
    `);

    expect(rows.map(({ name }) => name).toSorted()).toEqual(names.toSorted());
    expect(
      rows
        .filter(({ blocked }) => !blocked)
        .map(({ name }) => name)
        .toSorted(),
    ).toEqual(open.map(({ name }) => name).toSorted());
    await adminDb().execute(sql`delete from core_queue.job where data->>'orgId' = ${orgId}`);
    await standing(orgId, 'active');
  });

  it('puts the triggers back that an upgrade of pg-boss dropped', async () => {
    await adminDb().execute(sql`drop trigger core_hold_added on core_queue.job`);
    await adminDb().execute(sql`drop trigger core_hold_started on core_queue.job`);
    expect(await triggers()).toEqual([]);

    // As `pnpm db:migrate`: the owner, with no runtime role.
    await stopJobs();
    await closeDb();
    configureDb({ url: testDatabaseUrl(), poolMax: 2, applicationName: 'erxes-core-test' });
    await runMigrations({});
    expect(await triggers()).toEqual(['core_hold_added', 'core_hold_started']);
  });
});
