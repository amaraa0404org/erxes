import type { JobsService } from '~/modules/jobs/queues';
import type { CoreEnv, TunnelService } from '../bindings';
import type { Doorbell } from './doorbell';

/** What wrangler.doorbell.jsonc binds to the doorbell's Worker, and its one secret. */
export interface DoorbellEnv extends Pick<CoreEnv, 'CORE_LOCATION' | 'FAILURES' | 'VERSION'> {
  DOORBELL: { getByName: (name: string, options?: { locationHint?: string }) => Doorbell };
  /** Core's `JobWorker`, which runs the jobs. */
  JOBS: JobsService;
  /** Postgres itself: a pooler passes on no notices. */
  POSTGRES: TunnelService;
  /** The runtime role's login, as core's. */
  DATA_URL: string;
  /** A role to act as, where the login is another. */
  DATA_ROLE?: string;
}
