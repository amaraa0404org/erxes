import { PluginJobDelivery } from '@erxes/core-contract';
import {
  type Db,
  organizations,
  pluginInstallations,
  plugins,
  pluginVersions,
  type StoredPluginManifest,
  withOrg,
  withSystem,
} from '@erxes/core-db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { fail } from '~/http/errors';
import { sha256 } from '~/lib/crypto';
import { lateSince } from '~/lib/lateness';
import { traced } from '~/logger';
import { openOrg } from '~/modules/plans/standing';
import { defineJob, inTransaction, type JobQueue, queue, queueOptions } from '~/modules/jobs/jobs';
import { describeError, type RunningJob } from '~/modules/jobs/queues';
import { installedManifest, itsVersion } from './installedVersion';
import { activeInstallation, deliverToPlugin, installedWhere } from './pluginDelivery';
import { askWhoIsDue } from './pluginJobQuestion';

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

/** What `core_plugin_job` adds to a schedule's dedupe key: one unfinished run per organisation. */
const SCHEDULED = 'cron';

const scheduledKey = (plugin: string, orgId: string, name: string) =>
  [plugin, orgId, name, SCHEDULED].join(':');

/**
 * One attempt: POST `{ jobId, orgId, name, attempt, payload }` to
 * `<api.url>/jobs/<name>` with a 5-minute core token and
 * `Idempotency-Key: <job id>`. Anything but 2xx, or no answer in 50 s,
 * retries with the manifest's `retry` (core_enqueue_job writes it on the
 * job), else 8 attempts from 30 s up to 6 hours apart. After the last one the
 * job stays failed. Uninstalled, or the job left the manifest: nothing to send.
 *
 * A plugin runs at most 6 at a time on one server (its name is the job's group), of 12 workers: one
 * that hangs until the timeout never holds them all. Within a plugin an organisation's jobs take
 * turns with the others' (`core_plugin_job`). A scheduled run that succeeded leaves no row.
 */
export const pluginJob = defineJob({
  queue: JOB_QUEUE,
  timeoutSeconds: 60,
  concurrency: 12,
  perGroup: 6,
  forget: ({ orgId, dedupeKey, payload }) =>
    dedupeKey === scheduledKey(payload.plugin, orgId, payload.name),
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

type TimedJob = z.infer<typeof CronData>;

/** The open organisations whose installed version has the job at this time. */
const hasJob = ({ plugin, ...job }: TimedJob) =>
  and(
    installedWhere(plugin),
    openOrg(pluginInstallations),
    sql`${installedManifest}->'jobs' @> ${JSON.stringify([job])}::jsonb`,
  );

/**
 * Where to ask which organisations are due, and whom to ask about; null for a job every
 * organisation gets. A plugin an extension keeps isn't asked: it runs in the version, and with the
 * sites, of one organisation at a time.
 */
const questionOf = (timed: TimedJob) =>
  withSystem('who a plugin job may be due for', async (tx) => {
    const [plugin] = await tx
      .select({ manifest: plugins.manifest })
      .from(plugins)
      .where(and(eq(plugins.name, timed.plugin), isNull(plugins.publisher)));

    const url = plugin?.manifest?.api?.url;
    const job = plugin?.manifest?.jobs?.find(({ name }) => name === timed.name);

    if (!url || !job?.onlyWhenDue) return null;

    const having = await tx
      .select({ orgId: pluginInstallations.orgId })
      .from(pluginInstallations)
      .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
      .leftJoin(pluginVersions, itsVersion)
      .where(hasJob(timed));

    return { url, orgIds: having.map(({ orgId }) => orgId) };
  });

/**
 * A job in each organisation that has it, or in those of `due` alone, that has finished its last
 * run, so runs never pile up behind a slow plugin. A failed run waiting for its retry (up to 6
 * hours) runs now instead: the schedule keeps its pace, and the run its attempts.
 */
const queueEach = ({ plugin, name, ...timed }: TimedJob, due?: string[]) =>
  withSystem('plugin job schedule', async (tx) => {
    await tx.execute(sql`
      update core_queue.job set start_after = now()
      where name = ${JOB_QUEUE} and state = 'retry' and not blocked and start_after > now()
        and data->'payload'->>'plugin' = ${plugin} and data->'payload'->>'name' = ${name}
        and singleton_key = concat_ws(':', ${plugin}::text, data->>'orgId', ${name}::text, ${SCHEDULED}::text)
        ${due ? sql`and data->>'orgId' in ${due}` : sql.empty()}
    `);

    await tx
      .select({
        id: sql`core_plugin_job(${plugin}, ${pluginInstallations.orgId}, ${name}, '{}'::jsonb, null, ${SCHEDULED})`,
      })
      .from(pluginInstallations)
      .innerJoin(plugins, eq(plugins.name, pluginInstallations.plugin))
      .innerJoin(organizations, eq(organizations.id, pluginInstallations.orgId))
      .leftJoin(pluginVersions, itsVersion)
      .where(and(hasJob({ plugin, name, ...timed }), due && inArray(organizations.id, due)));
  });

/**
 * One occurrence of a job's `cron`: a job for each open organisation that has the plugin, one at a
 * time in each. An `onlyWhenDue` job goes to those the plugin names.
 */
const fanOut = async (raw: RunningJob) => {
  const timed = CronData.parse(raw.data);
  const question = await questionOf(timed);

  if (!question) {
    await queueEach(timed);

    return;
  }

  const due = await askWhoIsDue({ ...timed, url: question.url }, question.orgIds);

  if (due.length) await queueEach(timed, due);
};

/**
 * The queue pg-boss's cron pass fills: one schedule per plugin job with a `cron`, keyed by
 * `scheduleKeys`. A plugin that is slow to say who is due keeps its own share of the workers.
 */
export const pluginJobSchedules = {
  queues: [
    {
      name: CRON_QUEUE,
      options: queueOptions({ retry: { attempts: 3, delay: 60, maxDelay: 60 } }),
      concurrency: 9,
      perGroup: 3,
      run: (raw) => traced(`job ${CRON_QUEUE}`, () => fanOut(raw)),
    } satisfies JobQueue,
  ],
};

const BACKFILLS_A_MINUTE = 50;

/** Below every other job of the plugin, however many its organisation has waiting (`core_plugin_job`). */
const BACKFILL_PRIORITY = -1000;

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
        group: { id: plugin },
        startAfter: `${Math.floor((ahead + at) / BACKFILLS_A_MINUTE)} minutes`,
        priority: BACKFILL_PRIORITY,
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

/** A job that comes due again this soon needs no long retries. */
const OFTEN_MS = 15 * 60_000;

/** Once more before the next minute, or for about an hour. */
const RETRY_OFTEN = { retryLimit: 1, retryDelay: 10, retryBackoff: false };
const RETRY_LONG = { retryLimit: 7, retryDelay: 30, retryBackoff: true, retryDelayMax: 1800 };

/** pg-boss reads the expression: a 5-field cron, or what else it accepts. */
const retryOf = (job: ManifestJob & { cron: string }) => {
  try {
    const [first, second] = queue().previewSchedule(job.cron, { tz: 'UTC', count: 2 });

    return first && second && second.getTime() - first.getTime() <= OFTEN_MS
      ? RETRY_OFTEN
      : RETRY_LONG;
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

  const schedules = Array.from(scheduleKeys(plugin, timed), ([key, job]) => ({
    key,
    data: { plugin, name: job.name, cron: job.cron },
    retry: retryOf(job),
  }));

  const kept = new Set(schedules.map(({ key }) => key));
  const existing = await queue().getSchedules(CRON_QUEUE);

  await Promise.all([
    ...existing
      .filter((schedule) => schedule.key.startsWith(`${plugin}/`) && !kept.has(schedule.key))
      .map((schedule) => queue().unschedule(CRON_QUEUE, schedule.key, inTransaction(tx))),
    // One fan-out per job at a time: an exclusive queue's jobs need a key of their own.
    ...schedules.map(({ key, data, retry }) =>
      queue().schedule(CRON_QUEUE, data.cron, data, {
        key,
        singletonKey: key,
        group: { id: plugin },
        tz: 'UTC',
        ...retry,
        ...inTransaction(tx),
      }),
    ),
  ]);
};
