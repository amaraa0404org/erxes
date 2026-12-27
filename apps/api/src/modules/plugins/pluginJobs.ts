import { PluginJobDelivery } from '@erxes/core-contract';
import {
  type Db,
  pluginInstallations,
  plugins,
  pluginVersions,
  type StoredPluginManifest,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { sha256 } from '~/lib/crypto';
import { lateSince } from '~/lib/lateness';
import { traced } from '~/logger';
import { openOrg } from '~/modules/plans/standing';
import {
  defineJob,
  describeError,
  inTransaction,
  type JobQueue,
  queue,
  queueOptions,
  type RunningJob,
} from '~/modules/jobs/jobs';
import { installedManifest, itsVersion } from './installedVersion';
import { activeInstallation, deliverToPlugin, installedWhere } from './pluginDelivery';

const CORE_JOB_TYP = 'erxes-core-job+jwt';

const JOB_QUEUE = 'plugin.job';
const CRON_QUEUE = 'plugin.cron';

type ManifestJob = NonNullable<StoredPluginManifest['jobs']>[number];

/** Where the job goes and what runs it, while the plugin is installed here and still declares it. */
const targetOf = (orgId: string, plugin: string, name: string) =>
  withOrg(orgId, async (tx) => {
    const installation = await activeInstallation(tx, plugin);
    const url = installation?.manifest?.api?.url;

    return url && installation.manifest?.jobs?.some((job) => job.name === name)
      ? { url, run: installation.run }
      : null;
  });

/**
 * One attempt: POST `{ jobId, orgId, name, attempt, payload }` to
 * `<api.url>/jobs/<name>` with a 5-minute core token and
 * `Idempotency-Key: <job id>`. Anything but 2xx, or no answer in 50 s,
 * retries with the manifest's `retry` (core_enqueue_job writes it on the
 * job), else 8 attempts from 30 s up to 6 hours apart. After the last one the
 * job stays failed. Uninstalled, or the job left the manifest: nothing to send.
 */
export const pluginJob = defineJob({
  queue: JOB_QUEUE,
  timeoutSeconds: 60,
  concurrency: 5,
  payload: z.object({
    plugin: z.string(),
    name: z.string(),
    payload: z.record(z.string(), z.unknown()),
  }),
  async handle(job) {
    const { plugin, name } = job.payload;
    const target = await targetOf(job.orgId, plugin, name);

    if (!target) return;

    await deliverToPlugin({
      ...target,
      plugin,
      path: `/jobs/${name}`,
      orgId: job.orgId,
      kind: 'job',
      id: job.id,
      body: JSON.stringify(
        PluginJobDelivery.parse({
          jobId: job.id,
          orgId: job.orgId,
          name,
          attempt: job.attempt,
          payload: job.payload.payload,
          late: lateSince()?.toISOString(),
        }),
      ),
      typ: CORE_JOB_TYP,
      headers: { 'User-Agent': 'erxes-jobs/1' },
      timeoutMs: 50_000,
    });
  },
});

const CronData = z.object({
  plugin: z.string(),
  name: z.string(),
  /** Only where the version installed keeps this time: two in use may differ. */
  cron: z.string().optional(),
});

/**
 * One occurrence of a job's `cron`: a job for each open organisation that has the
 * plugin, deduped by the occurrence, so a retried fan-out adds none twice
 * while the first ones wait.
 */
const fanOut = (raw: RunningJob) =>
  withSystem('plugin job schedule', async (tx) => {
    const { plugin, ...job } = CronData.parse(raw.data);

    await tx
      .select({
        id: sql`core_plugin_job(${plugin}, ${pluginInstallations.orgId}, ${job.name}, '{}'::jsonb, null, ${`cron:${raw.id}`})`,
      })
      .from(pluginInstallations)
      .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
      .leftJoin(pluginVersions, itsVersion)
      .where(
        and(
          installedWhere(plugin),
          openOrg(pluginInstallations),
          sql`${installedManifest}->'jobs' @> ${JSON.stringify([job])}::jsonb`,
        ),
      );
  });

/** The queue pg-boss's cron pass fills: one schedule per plugin job with a `cron`, keyed by `scheduleKeys`. */
export const pluginJobSchedules = {
  queues: [
    {
      name: CRON_QUEUE,
      options: queueOptions({ retry: { attempts: 3, delay: 60, maxDelay: 60 } }),
      concurrency: 2,
      run: (raw) => traced(`job ${CRON_QUEUE}`, () => fanOut(raw)),
    } satisfies JobQueue,
  ],
};

const BACKFILLS_A_MINUTE = 50;

export const installJobs = (manifest: StoredPluginManifest | null | undefined) =>
  (manifest?.jobs ?? []).filter((job) => job.onInstall);

/**
 * The organisations just got the plugin, its new scopes or a version with a new `onInstall` job:
 * each of `jobs` runs once there, so the plugin backfills what it could not do before (a field's
 * values before it had `fields:write`). In the caller's transaction, so it exists only if that
 * commits, with the manifest's retry policy, and deduped per installation's last change. Other
 * jobs, such as a reply to a customer, go first.
 */
export const queueInstallJobs = async (
  tx: Db,
  plugin: string,
  jobs: ManifestJob[],
  installations: { orgId: string; updatedAt: Date }[],
  ahead = 0,
) => {
  if (!jobs.length || !installations.length) return;

  await queue().insert(
    JOB_QUEUE,
    installations.flatMap(({ orgId, updatedAt }, at) =>
      jobs.map((job) => ({
        data: { orgId, payload: { plugin, name: job.name, payload: {} } },
        // As core_plugin_job keys one: a job per plugin, organisation, name and change.
        singletonKey: `${plugin}:${orgId}:${job.name}:install:${updatedAt.toISOString()}`,
        startAfter: `${Math.floor((ahead + at) / BACKFILLS_A_MINUTE)} minutes`,
        priority: -1,
        ...(job.retry && {
          retryLimit: job.retry.attempts - 1,
          retryDelay: job.retry.delay,
          retryDelayMax: job.retry.maxDelay,
        }),
      })),
    ),
    inTransaction(tx),
  );
};

/**
 * Each timed job by its key, `<plugin>/<job>`. Versions in use at once may time a job differently:
 * the second time gets a key of its own. pg-boss allows letters, digits and `_-./` in one; plugin
 * and job names have no `/`.
 */
const scheduleKeys = (plugin: string, jobs: (ManifestJob & { cron: string })[]) => {
  const keys = new Map<string, ManifestJob & { cron: string }>();

  for (const job of jobs) {
    const key = `${plugin}/${job.name}`;
    const taken = keys.get(key);

    if (!taken) keys.set(key, job);
    else if (taken.cron !== job.cron) keys.set(`${key}/${sha256(job.cron).slice(0, 12)}`, job);
  }

  return keys;
};

/** pg-boss reads the expression: a 5-field cron, or what else it accepts. */
const assertSchedule = (job: ManifestJob & { cron: string }) => {
  try {
    queue().previewSchedule(job.cron, { tz: 'UTC', count: 1 });
  } catch (error) {
    throw fail(
      'INVALID_SCHEDULE',
      `Job "${job.name}" has a cron that doesn't parse (${job.cron}): ${describeError(error)}`,
    );
  }
};

/**
 * Brings the plugin's schedules in line with the `jobs` of its manifest (or of every version in
 * use, the released one first), in the caller's transaction: one per job with a `cron`, none for
 * the rest.
 */
export const schedulePluginJobs = async (tx: Db, plugin: string, jobs: ManifestJob[] = []) => {
  const timed = jobs.flatMap((job) => (job.cron ? [{ ...job, cron: job.cron }] : []));

  for (const job of timed) assertSchedule(job);

  const keys = scheduleKeys(plugin, timed);
  const existing = await queue().getSchedules(CRON_QUEUE);

  await Promise.all([
    ...existing
      .filter((schedule) => schedule.key.startsWith(`${plugin}/`) && !keys.has(schedule.key))
      .map((schedule) => queue().unschedule(CRON_QUEUE, schedule.key, inTransaction(tx))),
    // One fan-out per job at a time: an exclusive queue's jobs need a key of their own.
    ...Array.from(keys, ([key, { name, cron }]) =>
      queue().schedule(
        CRON_QUEUE,
        cron,
        { plugin, name, cron },
        { key, singletonKey: key, tz: 'UTC', ...inTransaction(tx) },
      ),
    ),
  ]);
};
