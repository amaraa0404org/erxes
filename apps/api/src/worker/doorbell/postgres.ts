import { checkedRole, WHO_AM_I } from '@erxes/core-db/databaseRole';
import { PgBoss } from 'pg-boss';
import { QUEUE_SETTINGS } from '~/modules/jobs/queues';
import { TunnelSocket } from '../tunnelSocket';
import type { DoorbellEnv } from './bindings';
import { log } from './log';

/**
 * The queue, over connections straight to Postgres through the tunnel, which encrypts them. It
 * claims jobs, runs the schedules, and retries or gives up on jobs whose time is over.
 */
export const queueOf = ({
  POSTGRES,
  DATA_URL,
  DATA_ROLE,
}: Pick<DoorbellEnv, 'POSTGRES' | 'DATA_URL' | 'DATA_ROLE'>) => {
  const { host } = new URL(DATA_URL);

  // pg-boss hands these to pg as they are; its own types don't name `stream`.
  const connection = {
    connectionString: DATA_URL,
    ssl: false,
    stream: () => new TunnelSocket(() => POSTGRES.connect(host)),
    ...(DATA_ROLE ? { options: `-c role=${checkedRole(DATA_ROLE)}` } : {}),
    application_name: 'erxes-doorbell',
    max: 5,
  };

  const boss = new PgBoss({
    ...connection,
    ...QUEUE_SETTINGS,
    supervise: true,
    schedule: true,
    // Its load report reads the process's CPU time, which a Worker doesn't tell.
    registerInstance: false,
    useListenNotify: true,
  });

  boss.on('error', (error) => log.error({ err: error }, 'job queue error'));
  boss.on('warning', (warning) => log.warn({ warning }, 'job queue warning'));

  return boss;
};

/** Whether row level security holds for the role of this row (`WHO_AM_I`). */
const isBound = (row: unknown) =>
  typeof row === 'object' && row !== null && 'bypassesRls' in row && row.bypassesRls === false;

/** The doorbell works as the runtime role, as core does: never as one that sees every row. */
export const refuseBypassingRole = async (boss: PgBoss) => {
  const { rows }: { rows: unknown[] } = await boss.getDb().executeSql(WHO_AM_I);

  if (!isBound(rows[0]))
    throw new Error(
      `the database role bypasses row level security: ${JSON.stringify(rows[0])}. DATA_URL must log in as the runtime role, or DATA_ROLE name it`,
    );
};

interface Heard {
  /** What a committed change announces (`core_live_topic`), as Postgres sent it. */
  signal: (payload: string) => void;
  /** It listens, at first or again: what was said before was missed. */
  listening: () => void;
}

/** Hears core's live updates, on a connection of its own that opens again when it is lost. */
export const listenLive = async (boss: PgBoss, { signal, listening }: Heard) => {
  const db = boss.getDb();

  if (!db.listen) throw new Error('the queue has no connection that can listen');

  return db.listen('core_live', signal, listening);
};
