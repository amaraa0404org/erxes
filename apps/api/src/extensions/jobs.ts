import { defineSchedule } from '~/modules/jobs/jobs';
import { extensions } from './extensions';

/** The queues for the extensions' schedules, started with core's own. */
export const extensionJobs = () =>
  extensions().flatMap(({ name, jobs = [] }) =>
    jobs.flatMap(
      (job) =>
        defineSchedule({ queue: `x.${name}.${job.name}`, cron: job.cron, run: job.run }).queues,
    ),
  );
