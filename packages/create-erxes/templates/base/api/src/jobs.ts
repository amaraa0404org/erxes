import type { PluginJobDelivery, PluginJobQuestion } from '@erxes/core-contract';
import { dueOrganizations } from '@erxes/plugin-sdk';
import { type SQL, sql } from 'drizzle-orm';
import { db, withOrg } from '#/db/client.ts';
import { items } from '#/db/schema.ts';
import { logger } from '#/logger.ts';

interface Job {
  /** A cron schedule in UTC: core runs the job for each organisation that has the plugin. */
  cron?: string;
  /** Only organisations where this is true get the `cron` job: a condition on their own rows. */
  due?: SQL;
  onInstall?: boolean;
  /** Throws to retry. A job can run more than once, so make it safe to repeat. */
  run: (job: PluginJobDelivery) => Promise<void>;
}

/**
 * The plugin's jobs, by name. Core POSTs each to `/api/jobs/<name>` and
 * retries until it answers 2xx. Queue one in a procedure's transaction:
 * `await enqueueJob(context.tx, { orgId, name: 'items.count', payload: {} })`.
 */
const JOBS: Record<string, Job> = {
  'items.count': {
    cron: '0 3 * * *',
    due: sql`exists (select 1 from ${items})`,
    run: async (job) => {
      const count = await withOrg(job.orgId, (tx) => tx.$count(items));

      logger.info({ orgId: job.orgId, count }, 'items counted');
    },
  },
};

/** The manifest's `jobs`. */
export const manifestJobs = Object.entries(JOBS).map(([name, { cron, due, onInstall }]) => ({
  name,
  ...(cron ? { cron } : {}),
  ...(due ? { onlyWhenDue: true } : {}),
  ...(onInstall ? { onInstall } : {}),
}));

export const runJob = async (job: PluginJobDelivery) => {
  const found = JOBS[job.name];

  if (!found) throw new Error(`No job ${job.name}`);

  await found.run(job);
};

/** Those of the question's organisations where the job has something to do; null: it can't say. */
export const whoIsDue = async ({ name, orgIds }: PluginJobQuestion) => {
  const due = JOBS[name]?.due;

  return due ? dueOrganizations(db, orgIds, due) : null;
};
