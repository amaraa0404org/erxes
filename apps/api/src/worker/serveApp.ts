import type { Server } from 'node:http';
import { type DbOptions, holdRequestPool, inRequest, rootDb } from '@erxes/core-db';
import { httpServerHandler } from 'cloudflare:node';
import { waitUntil } from 'cloudflare:workers';
import { sql } from 'drizzle-orm';
import { requestRunner } from './requests';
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
 * Serves a `node:http` app from a plain Worker, each request with database connections of its own
 * (`requestRunner`), which it has until its answer is sent whole or its caller has gone.
 */
export const serveApp = ({ server, port, database, prepare }: App) => {
  const handler = httpServerHandler({ port });
  const run = requestRunner({ database, prepare });

  // Before the app, which may answer at once.
  server.prependListener('request', (_request, response) => {
    // The background core's streams come here too, on connections of its own.
    if (!inRequest()) return;

    const letGo = holdRequestPool();

    response.once('close', () => waitUntil(letGo()));
  });

  return {
    fetch: (request: Request, env: unknown, context: unknown) =>
      run(() => handler.fetch(withWholeAgent(request), env, context)),
    /** Fails while the database doesn't answer. */
    ping: () => run(() => rootDb().execute(sql`select 1`)),
  };
};

export type ServedApp = ReturnType<typeof serveApp>;
