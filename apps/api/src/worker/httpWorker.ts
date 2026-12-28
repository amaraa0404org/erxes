import { loaded } from './failedStart';
import type { ServedApp } from './serveApp';

/** A plain Worker's app, loaded by the first request. */
export const httpWorker = (load: () => Promise<ServedApp>) => ({
  fetch: async (request: Request, env: unknown, context: unknown) =>
    (await loaded(load)).fetch(request, env, context),
  /** Whether it answers requests, its database too. */
  isRunning: () =>
    loaded(load)
      .then(({ ping }) => ping())
      .then(
        () => true,
        () => false,
      ),
});
