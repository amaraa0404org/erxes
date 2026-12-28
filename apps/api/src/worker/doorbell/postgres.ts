import { checkedRole, WHO_AM_I } from '@erxes/core-db/databaseRole';
import { PgBoss } from 'pg-boss';
import { QUEUE_SETTINGS } from '~/modules/jobs/queues';
import { type Hears, openEar } from '~/modules/live/ear';
import { TunnelSocket } from '../tunnelSocket';
import type { DoorbellEnv } from './bindings';
import { log } from './log';

type Reached = Pick<DoorbellEnv, 'POSTGRES' | 'DATA_URL' | 'DATA_ROLE'>;

/** A connection straight to Postgres through the tunnel, which encrypts it. */
const connectionOf = ({ POSTGRES, DATA_URL, DATA_ROLE }: Reached) => {
  const { host } = new URL(DATA_URL);

  return {
    connectionString: DATA_URL,
    ssl: false,
    stream: () => new TunnelSocket(() => POSTGRES.connect(host)),
    ...(DATA_ROLE ? { options: `-c role=${checkedRole(DATA_ROLE)}` } : {}),
    application_name: 'erxes-doorbell',
  };
};

/**
 * The queue: it claims jobs, runs the schedules, and retries or gives up on jobs whose time is over.
 */
export const queueOf = (bound: Reached) => {
  // pg-boss hands these to pg as they are; its own types don't name `stream`.
  const connection = { ...connectionOf(bound), max: 5 };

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

/** Hears core's live updates (`openEar`). It fails when it can't listen at first. */
export const listenLive = async (bound: Reached, { signal, listening, lost }: Hears) => {
  const first = Promise.withResolvers<void>();

  const ear = openEar(connectionOf(bound), {
    signal,
    listening: () => {
      listening();
      first.resolve();
    },
    lost: (error) => {
      lost(error);
      first.reject(error);
    },
  });

  try {
    await first.promise;
  } catch (error) {
    await ear.close();

    throw error;
  }

  return ear;
};
