import { automations, broadcastSchedules } from '@erxes/core-db';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { queue } from '~/modules/jobs/jobs';
import { JOBS } from '~/modules/jobs/registry';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { action, forCustomer } from './automations.fixture';
import { audienceOf, say } from './broadcasts.fixture';
import { useClosing, waitingOf } from './closing.fixture';
import { adminDb, useTestDatabase } from './db';
import { pluginApi } from './pluginApi';
import { settle } from './settle';

/** Each clock core has comes due, for every organisation at once. */
const tick = async () => {
  const [plugin] = await queue().getSchedules('plugin.cron');

  await Promise.all(JOBS.filter(({ cron }) => cron).map(({ name }) => queue().send(name, null)));
  await queue().send('plugin.cron', plugin?.data ?? null);
  await settle();
};

describe('the clocks of a closed workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useClosing();
  let api: Awaited<ReturnType<typeof pluginApi>>;

  beforeAll(async () => {
    api = await pluginApi(t.url(''));
  });

  afterAll(() => api.close());

  it('lets every time go by while it is closed, and starts at the next one', async () => {
    const scheduled = await t.active('Daily', {
      trigger: { kind: 'schedule', every: 'day', at: '09:00' },
      steps: [action('post', 'core.webhook.post', { url: t.receiverUrl('/daily') })],
    });

    const parent = await t.owner().broadcasts.create({
      name: 'weekly',
      channel: 'email',
      filter: audienceOf('nobody'),
      subject: 'Hi',
      content: say('Hi'),
    });

    await t.owner().broadcastSchedules.start({
      id: parent.id,
      frequency: 'day',
      at: '09:00',
      startsOn: '2026-01-01',
    });
    await t.client(await t.pluginToken()).plugins.registerManifest({
      title: 'HR',
      version: '2',
      api: { url: api.url },
      jobs: [{ name: 'sla.check', cron: '* * * * *' }],
    });

    const anHourAgo = sql`now() - interval '1 hour'`;

    const due = async () => {
      await adminDb()
        .update(automations)
        .set({ nextRunAt: anHourAgo })
        .where(eq(automations.id, scheduled));
      await adminDb().update(broadcastSchedules).set({ nextRunAt: anHourAgo });
    };

    const seen = async () => ({
      runs: (await t.runsOf(scheduled)).length,
      copies: (await t.owner().broadcasts.list({ parentId: parent.id })).data.length,
      plugin: api.jobs.filter(({ orgId }) => orgId === t.ids.org).length,
      elsewhere: api.jobs.filter(({ orgId }) => orgId === t.ids.otherOrg).length,
    });

    await settle();
    await t.close();
    await due();
    await tick();
    // No job was made, not even one that waits.
    expect(await waitingOf(t.ids.org)).toEqual([]);
    await t.open();
    expect(await seen()).toEqual({ runs: 0, copies: 0, plugin: 0, elsewhere: 1 });

    // The times that passed don't come back.
    await tick();
    expect(await seen()).toEqual({ runs: 0, copies: 0, plugin: 1, elsewhere: 2 });

    await due();
    await tick();
    expect(await seen()).toEqual({ runs: 1, copies: 1, plugin: 2, elsewhere: 3 });
  });

  it('is removed for good while it is closed, its waiting jobs too', async () => {
    await t.active(
      'Gone',
      forCustomer('Gone', [action('post', 'core.webhook.post', { url: t.receiverUrl('/gone') })]),
    );
    await t.owner().customers.create({ firstName: 'Gone' });
    await t.close();
    expect(await waitingOf(t.ids.org)).not.toEqual([]);

    await allWorkspaces.remove(t.ids.org, { now: true });
    await settle();
    expect(await allWorkspaces.get(t.ids.org)).toBeNull();
    // Its removal looks once more a day later.
    expect((await waitingOf(t.ids.org)).map(({ name }) => name)).toEqual(['saas.workspace.delete']);
    expect(t.posted.paths).not.toContain('/gone');
  });
});
