import { withoutValues } from '@erxes/plugin-sdk/logger';
import { extensionJobs } from '~/extensions/jobs';
import type { RunningJob } from '~/modules/jobs/queues';
import { JOBS } from '~/modules/jobs/registry';
import { settleJob, specOf } from '~/modules/jobs/runner';
import { prepareCore } from './bindCore';
import { requestRunner } from './requests';
import { jobDb } from './tunnel';

/**
 * Runs core's jobs in a plain Worker, each in a call of its own, for the doorbell that claims them
 * (`JobWorker`, `./index.ts`). Nothing of the HTTP app is loaded for it.
 */

/** Core's queues, and those of the extensions' schedules. */
const QUEUES = new Map([...JOBS, ...extensionJobs()].map((item) => [item.name, item]));

const run = requestRunner({ database: jobDb, prepare: prepareCore });

/** Rejects while this Worker can't work: the doorbell stores and logs what it throws. */
const answered = async <T>(answer: () => Promise<T>) => {
  try {
    return await run(answer);
  } catch (error) {
    throw withoutValues(error);
  }
};

/** Prepares as a job does, so the doorbell claims none for a core that could run none. */
export const queues = () => answered(async () => Array.from(QUEUES.values(), specOf));

export const runJob = (name: string, job: RunningJob) =>
  answered(() => settleJob(QUEUES.get(name), name, job));
