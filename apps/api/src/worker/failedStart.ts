import { withoutValues } from '@erxes/plugin-sdk/logger';

/** What the log says of a core that can't start: `scripts/deploy-worker.ts` looks for it. */
export const FAILED_START = 'a core could not start';

/** Loads a Worker's modules, which take longer than it may take to start; the next call tries again. */
export const loaded = async <T>(load: () => Promise<T>) => {
  try {
    return await load();
  } catch (error) {
    await logFailedStart(error);

    throw error;
  }
};

/** Logs why a core can't start. Settings nobody can read stop the logger too. */
export const logFailedStart = async (reason: unknown) => {
  const core = await import('~/logger').catch(() => null);

  if (core) {
    core.logger.error({ err: reason }, FAILED_START);

    return;
  }

  const safe = withoutValues(reason);
  const message = safe instanceof Error ? safe.message : String(safe);

  process.stdout.write(
    `${JSON.stringify({ level: 50, time: Date.now(), err: { message }, msg: FAILED_START })}\n`,
  );
};
