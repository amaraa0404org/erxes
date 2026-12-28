import { type DbOptions, holdRequestPool, perRequest } from '@erxes/core-db';
import { waitUntil } from 'cloudflare:workers';
import { loaded } from './failedStart';

/**
 * What a copy of a Worker does before the first call it takes, once: it fails while the Worker can't
 * work, and the next call tries again. Nothing here waits for what another call began, which ends
 * with that one: calls beside the first one prepare too.
 */
export const preparing = (prepare: () => Promise<unknown>) => {
  let isPrepared = false;

  return async () => {
    if (isPrepared) return;

    await loaded(prepare);
    isPrepared = true;
  };
};

interface Requests {
  /** The database settings of one request. */
  database: () => DbOptions;
  /** What the first request needs besides (`preparing`). */
  prepare: () => Promise<void>;
}

/**
 * What a plain Worker does for one call, a request or a job, with database connections of its own.
 * They end once `answer` has ended, what holds them (`holdRequestPool`) lets go, and the work left
 * for after that (`afterAnswer`) is done.
 */
export const requestRunner =
  ({ database, prepare }: Requests) =>
  <T>(answer: () => Promise<T>) =>
    perRequest(async () => {
      const letGo = holdRequestPool();

      try {
        await prepare();

        return await answer();
      } finally {
        waitUntil(letGo());
      }
    }, database());
