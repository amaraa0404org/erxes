import { z } from 'zod';

/** A plugin job's name, the last part of its address: `mail.sync`, `token-refresh`. */
export const JobName = z
  .string()
  .trim()
  .regex(
    /^[a-z][a-z0-9_.-]{0,59}$/,
    'lower case letters, digits and . _ - (starting with a letter)',
  );

/**
 * Attempts in all; the first retry waits `delay` seconds, each next one
 * about twice as long, up to `maxDelay`.
 */
export const JobRetry = z
  .object({
    attempts: z.int().min(1).max(25),
    delay: z.int().min(1).max(86_400),
    maxDelay: z
      .int()
      .min(1)
      .max(7 * 86_400),
  })
  .refine((retry) => retry.maxDelay >= retry.delay, 'maxDelay is at least delay');

export type JobRetry = z.infer<typeof JobRetry>;

const PluginJob = z
  .object({
    name: JobName,
    /** A cron schedule in UTC (`0 3 * * *`): one job per organisation each time it comes due. */
    cron: z.string().trim().min(1).max(100).optional(),
    /**
     * Each time `cron` comes due, core first asks the plugin which organisations have something to
     * do (`PluginJobQuestion`) and queues the job for those alone: never a second one while the
     * first waits, runs or retries. The next time asks again, so one that comes due often needs one
     * attempt. Without it, every organisation that has the plugin gets a job each time.
     */
    onlyWhenDue: z.boolean().optional(),
    /**
     * Also runs once for an organisation when it installs the plugin, approves the scopes a newer
     * version asks for, or has the plugin when a version first declares the job: a backfill of what
     * the plugin could not do before. A release to many starts 50 organisations a minute.
     */
    onInstall: z.boolean().optional(),
    /** Default: 8 attempts, 30 s, 6 hours. */
    retry: JobRetry.optional(),
  })
  .refine((job) => !job.onlyWhenDue || job.cron, 'onlyWhenDue goes with a cron');

/**
 * The manifest's `jobs`: background work at the plugin's API. The plugin
 * queues a job with `core_enqueue_job()` in its own transaction; core POSTs
 * each attempt to `<api.url>/jobs/<name>` with a core token and
 * `Idempotency-Key: <job id>`, and retries until it answers 2xx. A job with
 * `cron` also runs on that schedule, once for each organisation that has the plugin.
 */
export const PluginJobs = z
  .array(PluginJob)
  .max(50)
  .refine(
    (jobs) => new Set(jobs.map((job) => job.name)).size === jobs.length,
    'each job name once',
  );

/** One attempt of a plugin job, as core POSTs it to `<api.url>/jobs/<name>`. */
export const PluginJobDelivery = z.object({
  jobId: z.string(),
  orgId: z.string(),
  name: JobName,
  /** 1 on the first try. */
  attempt: z.int().min(1),
  payload: z.record(z.string(), z.unknown()),
  /**
   * When it was due, if that is over 24 hours ago: the workspace was closed. Write to no person
   * about it any more.
   */
  late: z.iso.datetime().optional(),
});

export type PluginJobDelivery = z.infer<typeof PluginJobDelivery>;

/** How many organisations one question names at most. */
export const JOB_QUESTION_MAX = 1000;

/**
 * What core asks before it queues an `onlyWhenDue` job, POSTed to `<api.url>/jobs/<name>/due`:
 * which of these organisations have something to do. A plugin that answers 404 doesn't know the
 * question: each of them gets its job.
 */
export const PluginJobQuestion = z.object({
  name: JobName,
  orgIds: z.array(z.string()).max(JOB_QUESTION_MAX),
});

export type PluginJobQuestion = z.infer<typeof PluginJobQuestion>;

/** The answer: those of the question's organisations that have something to do. */
export const PluginJobsDue = z.object({ orgIds: z.array(z.string()) });

export type PluginJobsDue = z.infer<typeof PluginJobsDue>;
