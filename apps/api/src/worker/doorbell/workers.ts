import type { PgBoss } from 'pg-boss';
import { createQueues, type JobsService, type QueueSpec, workQueue } from '~/modules/jobs/queues';
import type { RunClaimed } from './dispatch';
import { log } from './log';

const isSame = (one: QueueSpec | undefined, other: QueueSpec) =>
  one !== undefined && JSON.stringify(one) === JSON.stringify(other);

/**
 * Works the queues core's Worker has, as it tells them (`JobsService.queues`): this Worker knows
 * none by itself. A deploy of core changes them without one of the doorbell.
 */
export const queueWorkers = (boss: PgBoss, jobs: JobsService, run: RunClaimed) => {
  /** Queues that exist as core's version wants them. */
  const known = new Map<string, QueueSpec>();
  /** Queues whose jobs are claimed now. */
  const working = new Set<string>();
  let version: string | null = null;

  /** Claims no more of its jobs; the ones that run end as they would. */
  const rest = async (name: string) => {
    working.delete(name);
    await boss.offWork(name, { wait: false });
  };

  const work = async (spec: QueueSpec) => {
    working.add(spec.name);
    await workQueue(boss, spec, (job) => run(spec.name, job));
  };

  /**
   * Takes away the schedules core has no more, those from before this doorbell started too. Core's
   * have no key; the ones of plugins do (`schedulePluginJobs`), and stay.
   */
  const unschedule = async (specs: QueueSpec[]) => {
    const scheduled = new Set(specs.flatMap(({ name, cron }) => (cron ? [name] : [])));
    const all = await boss.getSchedules();
    const gone = all.filter(({ name, key }) => key === '' && !scheduled.has(name));

    await Promise.all(gone.map(({ name }) => boss.unschedule(name)));
  };

  const apply = async (specs: QueueSpec[]) => {
    const names = new Set(specs.map(({ name }) => name));
    const gone = [...known.keys()].filter((name) => !names.has(name));
    const changed = specs.filter((spec) => !isSame(known.get(spec.name), spec));

    await Promise.all([...gone, ...changed.map(({ name }) => name)].map(rest));
    gone.forEach((name) => known.delete(name));
    await createQueues(boss, changed, { schedule: true });
    await unschedule(specs);
    changed.forEach((spec) => known.set(spec.name, spec));
    await Promise.all(specs.filter(({ name }) => !working.has(name)).map(work));
  };

  return {
    /** Which of core's versions runs the jobs; null while none does. */
    version: () => version,
    /** Follows core's Worker to the version that is live. */
    follow: async () => {
      const live = await jobs.version();

      if (live === version) return;

      const specs = await jobs.queues();

      await apply(specs);
      version = live;
      log.info({ version, queues: specs.length }, 'works the queues of core');
    },
    /**
     * Claims nothing until `follow` succeeds: core's Worker can run no job now, and each one claimed
     * would lose an attempt.
     */
    pause: async () => {
      version = null;
      await Promise.all([...working].map(rest));
    },
    /** How long the longest job may take, in seconds. */
    longest: () =>
      Math.max(0, ...Array.from(known.values(), ({ options }) => options.expireInSeconds ?? 0)),
  };
};
