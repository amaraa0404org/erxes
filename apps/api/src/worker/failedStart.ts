import { withoutValues } from '@erxes/plugin-sdk/logger';

/** What the log says of a core that can't start: `scripts/deploy-worker.ts` looks for it. */
export const FAILED_START = 'a core could not start';

/** Logs why a core can't start. Settings nobody can read stop the logger too. */
export const logFailedStart = async (reason: unknown) => {
  const loaded = await import('~/logger').catch(() => null);

  if (loaded) {
    loaded.logger.error({ err: reason }, FAILED_START);

    return;
  }

  const safe = withoutValues(reason);
  const message = safe instanceof Error ? safe.message : String(safe);

  process.stdout.write(
    `${JSON.stringify({ level: 50, time: Date.now(), err: { message }, msg: FAILED_START })}\n`,
  );
};
