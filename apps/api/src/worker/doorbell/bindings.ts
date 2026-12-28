import type { JobsService } from '~/modules/jobs/queues';
import type { AgentRoom } from '../agents/agentRooms';
import type { CoreEnv, TunnelService } from '../bindings';
import type { Objects } from '../objects';
import type { Doorbell } from './doorbell';

/** What wrangler.doorbell.jsonc binds to the doorbell's Worker, and its one secret. */
export interface DoorbellEnv extends Pick<CoreEnv, 'CORE_LOCATION' | 'FAILURES' | 'VERSION'> {
  DOORBELL: Objects<Doorbell>;
  /** Core's `JobWorker`, which runs the jobs. */
  JOBS: JobsService;
  /** The rooms browsers listen in (`Live`). */
  LIVE: Objects<AgentRoom>;
  /** Core's agents, of which the open ones listen too (`Agent`). */
  AGENT: Objects<AgentRoom>;
  /** Postgres itself: a pooler passes on no notices. */
  POSTGRES: TunnelService;
  /** The runtime role's login, as core's. */
  DATA_URL: string;
  /** A role to act as, where the login is another. */
  DATA_ROLE?: string;
}
