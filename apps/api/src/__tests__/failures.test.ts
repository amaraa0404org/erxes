import { withOrg } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { setBindings } from '~/lib/platform';
import { defineJob } from '~/modules/jobs/jobs';
import { addQueues } from '~/modules/jobs/runner';
import { allWorkspaces } from '~/modules/organizations/workspaces.service';
import { action, forCustomer } from './automations.fixture';
import { adminDb, useTestDatabase } from './db';
import { settle } from './settle';
import { useTwoOrgs } from './support';

describe('what fails is counted by workspace', { timeout: 120_000 }, () => {
  useTestDatabase();

  const t = useTwoOrgs();
  const counted: { orgId: string; path: string; code: string }[] = [];

  beforeAll(() => setBindings({ countFailure: (failure) => void counted.push(failure) }));

  beforeEach(() => {
    counted.length = 0;
  });

  afterAll(() => setBindings({}));

  it('a call core couldn’t answer, by its name alone', async () => {
    await adminDb().execute(sql`alter table core_tags rename to core_tags_gone`);

    await expect(t.owner().tags.list({ type: 'customer' })).rejects.toMatchObject({
      status: 500,
    });
    await adminDb().execute(sql`alter table core_tags_gone rename to core_tags`);

    expect(counted).toEqual([{ orgId: t.ids.org, path: 'tags.list', code: '500' }]);
  });

  it('not what the caller got wrong', async () => {
    await expect(t.member().tags.create({ type: 'customer', name: '' })).rejects.toMatchObject({
      defined: true,
    });
    await expect(t.owner().customers.get({ id: 'nobody' })).rejects.toMatchObject({
      defined: true,
    });
    await fetch(t.url('/core/v1/nothing-here'), { headers: t.headers(await t.token()) });
    await fetch(t.url('/core/v1/customers'));

    expect(counted).toEqual([]);
  });

  it('not a paused workspace, which answers 503 by itself', async () => {
    const { hookUrl } = await t.owner().automations.create({
      name: 'Orders',
      definition: forCustomer('Nobody', [action('note', 'core.note.add', { body: 'hi' })]),
    });

    const { pathname, search } = new URL(hookUrl ?? '');

    await allWorkspaces.setStatus(t.ids.org, 'suspended', { reason: 'Unpaid' });

    const answer = await fetch(t.url(`${pathname}${search}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    });

    await allWorkspaces.setStatus(t.ids.org, 'active');

    expect(answer.status).toBe(503);
    expect(counted).toEqual([]);
  });

  it('a job, once it gave up', async () => {
    const job = defineJob({
      queue: 'test.failing',
      payload: z.object({}),
      retry: { attempts: 1 },
      handle: () => Promise.reject(new Error('broken for bat@example.com')),
    });

    await addQueues(job.queues, { schedule: false });
    await withOrg(t.ids.org, (tx) => job.enqueue(tx, { orgId: t.ids.org, payload: {} }));
    await settle();

    expect(counted).toEqual([{ orgId: t.ids.org, path: 'test.failing', code: 'job' }]);
  });
});
