import { logFailedStart } from './failedStart';
import type { ServedApp } from './serveApp';

/**
 * A plain Worker's app, loaded by the first request: its modules take longer than a Worker may take
 * to start. A start that fails is logged, and the next request tries again.
 */
export const httpWorker = (load: () => Promise<ServedApp>) => {
  const app = async () => {
    try {
      return await load();
    } catch (error) {
      await logFailedStart(error);

      throw error;
    }
  };

  return {
    fetch: async (request: Request, env: unknown, context: unknown) =>
      (await app()).fetch(request, env, context),
    /** Whether it answers requests, its database too. */
    isRunning: () =>
      app()
        .then(({ ping }) => ping())
        .then(
          () => true,
          () => false,
        ),
  };
};
