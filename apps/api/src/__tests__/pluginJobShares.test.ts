import { enqueueJob, type JobInput } from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { EventEmitter, once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { pluginRoleSql } from '~/modules/plugins/pluginRole';
import { adminDb, testDatabaseUrl, useTestDatabase } from './db';
import { pluginApi } from './pluginApi';
import { settle } from './settle';
import { useTwoOrgs } from './support';

/** How plugins, and the organisations within one, share the workers. */
describe("plugin jobs' share of the workers", { timeout: 240_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  let api: Awaited<ReturnType<typeof pluginApi>>;
  let pool: Pool;
  let plugin: NodePgDatabase;

  const enqueue = (job: JobInput) => plugin.transaction((tx) => enqueueJob(tx, job));

  beforeAll(async () => {
    api = await pluginApi(t.url(''));
    await adminDb().execute(sql.raw(pluginRoleSql('hr')));
    await adminDb().execute(sql.raw('GRANT erxes_plugin_hr TO current_user'));
    pool = new Pool({
      connectionString: testDatabaseUrl(),
      max: 1,
      options: '-c role=erxes_plugin_hr',
    });
    plugin = drizzle({ client: pool });
    await t.client(await t.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '2',
      api: { url: api.url },
      jobs: [{ name: 'mail.sync' }],
    });
  });

  beforeEach(() => {
    api.jobs.length = 0;
  });

  afterAll(async () => {
    await api.close();
    await pool.end();
  });

  it("counts an event in its organisation's share, and a plugin's job in the plugin's", async () => {
    await enqueue({ orgId: t.ids.org, name: 'mail.sync' });
    await t.owner().customers.create({ firstName: 'Grouped' });

    const { rows } = await adminDb().execute(sql`
      select distinct split_part(name, '.', 1) as made, group_id as share
      from core_queue.job where name = 'plugin.job' or (name like 'event.%' and name not like '%.dead')
      order by made
    `);

    expect(rows).toEqual([
      { made: 'event', share: t.ids.org },
      { made: 'plugin', share: 'hr' },
    ]);
    await settle();
  });

  it('gives an organisation its turn before the many another one queued earlier', async () => {
    for (let n = 0; n < 20; n += 1)
      await enqueue({ orgId: t.ids.org, name: 'mail.sync', payload: { account: `q${n}` } });

    await enqueue({ orgId: t.ids.otherOrg, name: 'mail.sync' });
    await settle();

    expect(api.jobs).toHaveLength(21);
    // Six run at a time.
    expect(api.jobs.slice(0, 6).map(({ orgId }) => orgId)).toContain(t.ids.otherOrg);
  });

  it('runs at most six jobs of one plugin at a time, so one that hangs leaves workers free', async () => {
    api.jobs.length = 0;

    const hang = new EventEmitter();

    api.answers.job = async () => {
      await once(hang, 'answer');
    };

    for (let n = 0; n < 15; n += 1)
      await enqueue({ orgId: t.ids.org, name: 'mail.sync', payload: { account: `h${n}` } });

    const settled = settle();

    try {
      await vi.waitFor(() => expect(api.jobs).toHaveLength(6), 10_000);
      // Longer than a worker's poll: the rest wait.
      await sleep(6000);
      expect(api.jobs).toHaveLength(6);
    } finally {
      api.answers.job = () => Promise.resolve();
      hang.emit('answer');
    }

    await settled;
    expect(new Set(api.jobs.map((job) => job.jobId)).size).toBe(15);
    expect(api.jobs).toHaveLength(15);
  });
});
