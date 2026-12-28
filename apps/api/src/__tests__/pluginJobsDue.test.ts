import type { PluginManifest } from '@erxes/core-contract';
import { dueOrganizations, verifyCoreJobQuestion } from '@erxes/plugin-sdk';
import { type SQL, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { setTimeout as sleep } from 'node:timers/promises';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { z } from 'zod';
import { queue } from '~/modules/jobs/jobs';
import { startWorkers, stopWorkers } from '~/modules/jobs/runner';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { rotatePluginSecret } from '~/modules/plugins/plugins.service';
import { pluginRoleSql } from '~/modules/plugins/pluginRole';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';
import { HR_SECRET } from './plugin';
import { pluginApi } from './pluginApi';
import { settle } from './settle';
import { useTwoOrgs } from './support';

type Jobs = NonNullable<z.input<typeof PluginManifest>['jobs']>;

const EVERY_MINUTE = '* * * * *';

const JOBS: Jobs = [
  {
    name: 'posts.publish',
    cron: EVERY_MINUTE,
    onlyWhenDue: true,
    retry: { attempts: 1, delay: 30, maxDelay: 30 },
  },
  { name: 'reports.nightly', cron: '0 3 * * *', onlyWhenDue: true },
];

/** The hr plugin's posts to publish: a job goes only where one is due. */
const DUE = sql`exists (select 1 from hr_posts where status = ${'waiting'} and at <= now())`;

const post = (orgId: string, at: SQL) =>
  adminDb().execute(sql`insert into hr_posts values (${orgId}, 'waiting', ${at})`);

/** The mute plugin's first question: how it stands, and how long after it was due it is over for good. */
const firstQuestion = async () => {
  const { rows } = await adminDb().execute<{ state: string; attempts: number; next: number }>(sql`
    select state::text, retry_limit + 1 as attempts,
      extract(epoch from start_after - created_on)::int as next
    from core_queue.job where name = 'plugin.cron' and group_id = 'mute'
    order by started_on nulls last limit 1
  `);

  return rows[0];
};

/** What pg-boss's cron pass sends when each of the plugin's schedules comes due. */
const tick = async (name: string) => {
  const schedules = await queue().getSchedules('plugin.cron');

  await Promise.all(
    schedules
      .filter(({ key }) => key.startsWith(`${name}/`))
      .map(({ key, data, options }) =>
        queue().send('plugin.cron', data ?? null, {
          retryLimit: options?.retryLimit,
          retryDelay: options?.retryDelay,
          retryBackoff: options?.retryBackoff,
          group: options?.group,
          singletonKey: key,
        }),
      ),
  );
};

describe('jobs only where something is due', { timeout: 240_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  let pool: Pool;
  let api: Awaited<ReturnType<typeof pluginApi>>;
  let plugin: NodePgDatabase;

  const register = async (name: string, secret: string, url: string, jobs: Jobs) => {
    const { access_token } = await t.client().plugins.token({
      grant_type: 'client_credentials',
      client_id: name,
      client_secret: secret,
    });

    await t.client(access_token).plugins.registerManifest({
      title: name,
      version: '2',
      api: { url },
      jobs,
    });
  };

  const ask = (question: SQL, orgIds = [t.ids.org, t.ids.otherOrg]) =>
    dueOrganizations(plugin, orgIds, question);

  const published = () => api.jobs.filter(({ name }) => name === 'posts.publish');

  beforeAll(async () => {
    api = await pluginApi(t.url(''));
    // A role of its own: other files make hr's, and roles belong to the whole server.
    await adminDb().execute(sql.raw(pluginRoleSql('testdue')));
    await adminDb().execute(sql.raw('GRANT erxes_plugin_testdue TO current_user'));
    pool = new Pool({
      connectionString: testDatabaseUrl(),
      max: 1,
      options: '-c role=erxes_plugin_testdue',
    });
    plugin = drizzle({ client: pool });
    await plugin.execute(
      sql`create table hr_posts (org_id text not null, status text not null, at timestamptz)`,
    );
    await plugin.execute(sql`select core_enable_tenant_rls('hr_posts')`);
    await register('hr', HR_SECRET, api.url, JOBS);
    api.answers.due = ({ orgIds }) => ask(DUE, orgIds);
  });

  beforeEach(async () => {
    await settle();
    await adminDb().execute(sql`delete from hr_posts`);
    api.jobs.length = 0;
    api.questions.length = 0;
    api.questionRequests.length = 0;
  });

  afterAll(async () => {
    await api.close();
    await pool.end();
  });

  it('makes no job while nothing is due, and one where something is', async () => {
    await post(t.ids.org, sql`now() + interval '1 hour'`);
    await tick('hr');
    await settle();

    expect(api.rejected).toEqual([]);
    expect(api.questions.map(({ name }) => name).toSorted()).toEqual([
      'posts.publish',
      'reports.nightly',
    ]);
    expect(api.questions[0]?.orgIds.toSorted()).toEqual([t.ids.org, t.ids.otherOrg].toSorted());
    expect(api.jobs).toEqual([]);

    await post(t.ids.otherOrg, sql`now()`);
    await tick('hr');
    await settle();

    expect(published().map(({ orgId, attempt }) => ({ orgId, attempt }))).toEqual([
      { orgId: t.ids.otherOrg, attempt: 1 },
    ]);
  });

  it('never has two in one organisation, and asks again after one that failed', async () => {
    await post(t.ids.org, sql`now()`);
    api.jobAnswers.push(500, 500);
    await tick('hr');
    await settle();
    // The nightly one waits for its retry, the frequent one is over.
    expect(api.jobs).toHaveLength(2);

    // The next occurrence doesn't wait that out: it retries the job there is.
    await tick('hr');
    await settle();
    expect(api.jobs.map(({ name }) => name).toSorted()).toEqual([
      'posts.publish',
      'posts.publish',
      'reports.nightly',
      'reports.nightly',
    ]);

    const nightly = api.jobs.filter(({ name }) => name === 'reports.nightly');

    expect(nightly.map(({ attempt }) => attempt)).toEqual([1, 2]);
    expect(new Set(nightly.map(({ jobId }) => jobId)).size).toBe(1);
  });

  it('gives each organisation its job when the plugin does not know the question yet', async () => {
    const answer = api.answers.due;

    api.answers.due = () => Promise.resolve(404);
    await tick('hr');
    await settle();
    api.answers.due = answer;

    expect(
      published()
        .map(({ orgId }) => orgId)
        .toSorted(),
    ).toEqual([t.ids.org, t.ids.otherOrg].toSorted());
  });

  it('makes no job for an organisation that was not asked about', async () => {
    const answer = api.answers.due;

    await t.other().plugins.uninstall({ name: 'hr' });
    api.answers.due = () => Promise.resolve([t.ids.org, t.ids.otherOrg, 'made-up']);
    await tick('hr');
    await settle();
    api.answers.due = answer;
    await t.other().plugins.install({ name: 'hr' });

    expect(published().map(({ orgId }) => orgId)).toEqual([t.ids.org]);
  });

  it('neither asks about a closed organisation nor gives it a job', async () => {
    const answer = api.answers.due;

    await allWorkspaces.setStatus(t.ids.otherOrg, 'suspended', { reason: 'Unpaid' });
    api.answers.due = () => Promise.resolve([t.ids.org, t.ids.otherOrg]);
    await tick('hr');
    await settle();
    expect(api.questions.map(({ orgIds }) => orgIds)).toEqual([[t.ids.org], [t.ids.org]]);

    await allWorkspaces.setStatus(t.ids.otherOrg, 'active');
    await settle();
    api.answers.due = answer;

    expect(published().map(({ orgId }) => orgId)).toEqual([t.ids.org]);
  });

  it('asks each organisation about its own rows alone, and leaves nothing on the connection', async () => {
    await post(t.ids.otherOrg, sql`now()`);

    expect(await ask(DUE)).toEqual([t.ids.otherOrg]);
    expect(await ask(sql`(select count(*) from hr_posts) = 0`)).toEqual([t.ids.org]);
    // A value with a quote and a dollar in it stays a value.
    expect(await ask(sql`${"it's $question$ here"} = 'x'`)).toEqual([]);

    // A question that fails is no obstacle to the next one on the same connection.
    await post(t.ids.otherOrg, sql`now()`);
    await expect(ask(sql`(select at from hr_posts) <= now()`)).rejects.toThrow('Failed query');
    expect(await ask(DUE)).toEqual([t.ids.otherOrg]);

    const { rows } = await plugin.execute(sql`
      select current_setting('app.org_id', true) as org, (select count(*)::int from hr_posts) as seen,
        (select count(*)::int from pg_prepared_statements where name = 'core_due_question') as left
    `);

    expect(rows).toEqual([{ org: '', seen: 0, left: 0 }]);
  });

  it('counts an organisation whose own values break the condition as due, and answers for the others', async () => {
    await post(t.ids.org, sql`now() + interval '1 hour'`);
    await adminDb().execute(
      sql`insert into hr_posts values (${t.ids.otherOrg}, 'Mars/Base', now())`,
    );

    const inZone = sql`exists (select 1 from hr_posts where status <> 'waiting' and now() at time zone status > at)`;

    expect(await ask(inZone, [t.ids.otherOrg, t.ids.org])).toEqual([t.ids.otherOrg]);
  });

  it('signs the question for this plugin and body', async () => {
    const options = { coreUrl: t.url(''), plugin: 'hr' };

    await tick('hr');
    await settle();

    const [asked] = api.questionRequests;

    await expect(verifyCoreJobQuestion(undefined, '{}', options)).rejects.toThrow('no core token');
    await expect(
      verifyCoreJobQuestion(
        asked?.authorization,
        asked?.raw.replace(t.ids.org, 'x') ?? '',
        options,
      ),
    ).rejects.toThrow('the body does not match the token');
    await expect(
      verifyCoreJobQuestion(asked?.authorization, asked?.raw ?? '', { ...options, plugin: 'ecom' }),
    ).rejects.toThrow(/"aud"/);
  });

  it('refuses onlyWhenDue without a cron', async () => {
    await expect(
      register('hr', HR_SECRET, api.url, [{ name: 'posts.publish', onlyWhenDue: true }]),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('keeps every other plugin on time while one answers after 30 s and one never', async () => {
    const late = await pluginApi(t.url(''), 'late');
    const mute = await pluginApi(t.url(''), 'mute');
    const stop = new AbortController();

    const clocks = ['a', 'b', 'c', 'd'].map((name) => ({
      name,
      cron: EVERY_MINUTE,
      onlyWhenDue: true,
    }));

    late.answers.due = () =>
      sleep(30_000, [t.ids.org], { signal: stop.signal }).catch(() => [] as string[]);
    mute.answers.due = () =>
      sleep(3_600_000, [], { signal: stop.signal }).catch(() => [] as string[]);

    for (const [name, url] of [
      ['late', late.url],
      ['mute', mute.url],
    ] as const) {
      await register(name, await rotatePluginSecret(name), url, clocks);
      await t.owner().plugins.install({ name });
    }

    await startWorkers();

    try {
      await tick('late');
      await tick('mute');
      await vi.waitFor(() => {
        expect(late.questions.length).toBeGreaterThan(1);
        expect(mute.questions.length).toBeGreaterThan(1);
      }, 10_000);

      // Two of its minutes, while the others' questions hang.
      for (const minute of [1, 2]) {
        const asked = api.questions.length;
        const from = Date.now();

        await post(t.ids.org, sql`now()`);
        await tick('hr');
        await vi.waitFor(() => expect(api.questions).toHaveLength(asked + 2), 10_000);
        expect(Date.now() - from).toBeLessThan(6000);
        await vi.waitFor(() => expect(published()).toHaveLength(minute), 10_000);
        await sleep(1000);
      }

      // Nor does it hold up its own next minute: 20 s for an answer, and once more 10 s later.
      await vi.waitFor(
        async () => expect(await firstQuestion()).toMatchObject({ state: 'retry', attempts: 2 }),
        25_000,
      );

      const next = (await firstQuestion())?.next ?? 60;

      expect(next).toBeLessThan(40);
    } finally {
      stop.abort();
      await stopWorkers();
      await late.close();
      await mute.close();
    }
  });
});
