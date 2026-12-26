import { type Host, runInHost } from '@erxes/core-db/host';
import type { Server } from './server';

interface Shift {
  host: Host;
  /** Whether it could start. */
  started: Promise<boolean>;
}

/**
 * What the background core does besides live updates: jobs, schedules, the Discord connections. It
 * works while its deploy runs. Each shift has connections of its own, so one can start while the
 * one before ends its jobs.
 */
export const backgroundWork = (server: Server, newHost: () => Host) => {
  let shift: Shift | null = null;
  let works = false;
  const ending = new Set<Promise<void>>();

  const stop = () => {
    if (!shift) return;

    const { host, started } = shift;

    shift = null;
    works = false;

    const ended = started
      .then(() => runInHost(host, server.stopWork))
      .catch((error: unknown) => {
        server.log.error({ err: error }, 'the background core could not end its work');
      })
      .finally(() => ending.delete(ended));

    ending.add(ended);
  };

  const begin = async (host: Host) => {
    try {
      await runInHost(host, server.startWork);
      works = shift?.host === host;
    } catch (error) {
      server.log.error({ err: error }, 'the background core could not start its work');

      // Half started is no use: the next tick starts it anew.
      if (shift?.host === host) stop();
    }

    return works;
  };

  const start = () => {
    if (!shift) {
      const host = newHost();

      shift = { host, started: Promise.resolve(false) };
      shift.started = begin(host);
    }

    return shift.started;
  };

  return {
    /** Answers whether it works now. */
    start,
    /** Takes no new jobs, and ends the ones it runs. */
    stop,
    works: () => works,
    isStarting: () => shift !== null && !works,
    isOver: () => !shift && ending.size === 0,
  };
};

export type BackgroundWork = ReturnType<typeof backgroundWork>;
