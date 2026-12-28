import type { Server } from 'node:http';
import { type DbOptions, holdRequestPool, inRequest, perRequest, rootDb } from '@erxes/core-db';
import { httpServerHandler } from 'cloudflare:node';
import { waitUntil } from 'cloudflare:workers';
import { sql } from 'drizzle-orm';
import { logFailedStart } from './failedStart';
import { withWholeAgent } from './wholeAgent';

interface App {
  /** Listens at `port` inside the Worker: only the Worker reaches it. */
  server: Server;
  port: number;
  /** The database settings of one request. */
  database: () => DbOptions;
  /** What the first request needs besides: it fails while this Worker can't work. */
  prepare: () => Promise<unknown>;
}

/**
 * Serves a `node:http` app from a plain Worker, each request with database connections of its own.
 * They end once its answer is sent whole or its caller has gone, and the work it left for after
 * that (`afterAnswer`) is done. Nothing here waits for what another request began, which ends with
 * that one: requests beside the first one prepare too.
 */
export const serveApp = ({ server, port, database, prepare }: App) => {
  const handler = httpServerHandler({ port });
  let isPrepared = false;

  // Before the app, which may answer at once.
  server.prependListener('request', (_request, response) => {
    // The background core's streams come here too, on connections of its own.
    if (!inRequest()) return;

    const letGo = holdRequestPool();

    response.once('close', () => waitUntil(letGo()));
  });

  const start = async () => {
    try {
      await prepare();
    } catch (error) {
      await logFailedStart(error);

      throw error;
    }

    isPrepared = true;
  };

  /** Runs `answer` as one request. */
  const run = <T>(answer: () => Promise<T>) =>
    perRequest(async () => {
      // Until the server has the request, or never does.
      const letGo = holdRequestPool();

      try {
        if (!isPrepared) await start();

        return await answer();
      } finally {
        waitUntil(letGo());
      }
    }, database());

  return {
    fetch: (request: Request, env: unknown, context: unknown) =>
      run(() => handler.fetch(withWholeAgent(request), env, context)),
    /** Fails while the database doesn't answer. */
    ping: () => run(() => rootDb().execute(sql`select 1`)),
  };
};

export type ServedApp = ReturnType<typeof serveApp>;
