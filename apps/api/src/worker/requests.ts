import { type DbOptions, holdRequestPool, perRequest } from '@erxes/core-db';
import { waitUntil } from 'cloudflare:workers';
import { loaded } from './failedStart';

interface Requests {
  /** The database settings of one request. */
  database: () => DbOptions;
  /** What the first request needs besides: it fails while this Worker can't work. */
  prepare: () => Promise<unknown>;
}

/**
 * What a plain Worker does for one call, a request or a job, with database connections of its own.
 * They end once `answer` has ended, what holds them (`holdRequestPool`) lets go, and the work left
 * for after that (`afterAnswer`) is done. Nothing here waits for what another call began, which ends
 * with that one: calls beside the first one prepare too.
 */
export const requestRunner = ({ database, prepare }: Requests) => {
  let isPrepared = false;

  return <T>(answer: () => Promise<T>) =>
    perRequest(async () => {
      const letGo = holdRequestPool();

      try {
        if (!isPrepared) {
          await loaded(prepare);
          isPrepared = true;
        }

        return await answer();
      } finally {
        waitUntil(letGo());
      }
    }, database());
};
