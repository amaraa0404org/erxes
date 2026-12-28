import type { Server } from './server';

/**
 * What the background core does while its deploy runs, besides answering calls: jobs, schedules, the
 * Discord connections. It may be told to begin again while what it did before is still ending.
 */
export const backgroundWork = (server: Server) => {
  let started: Promise<boolean> | null = null;
  let ending: Promise<void> | null = null;
  let works = false;

  const stop = () => {
    if (!started) return;

    const begun = started;

    started = null;
    works = false;
    ending = begun
      .then(server.stopWork)
      .catch((error: unknown) => {
        server.log.error({ err: error }, 'the background core could not end its work');
      })
      .finally(() => {
        ending = null;
      });
  };

  const begin = async () => {
    try {
      await server.startWork();
      works = started !== null;
    } catch (error) {
      server.log.error({ err: error }, 'the background core could not start its work');
      // Half started is no use: the next tick starts it anew.
      stop();
    }

    return works;
  };

  return {
    /** Answers whether it works now. It begins once what it did before has ended. */
    start: () => {
      if (ending) return Promise.resolve(false);

      started ??= begin();

      return started;
    },
    /** Takes no new jobs, and ends the ones it runs. */
    stop,
    works: () => works,
    isStarting: () => started !== null && !works,
    isOver: () => !started && !ending,
  };
};

export type BackgroundWork = ReturnType<typeof backgroundWork>;
