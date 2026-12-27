import { AsyncLocalStorage } from 'node:async_hooks';

/** As `core_standing_changed` counts it (drizzle/0234_closed_means_stopped.sql). */
const LATE_MS = 24 * 3600 * 1000;

export const isLate = (dueAt: Date) => Date.now() - dueAt.getTime() > LATE_MS;

/**
 * When the work now running was due, if that is more than 24 hours ago: its organisation was
 * closed then. What it starts at once is as late, so a message at the end of the chain knows.
 */
const storage = new AsyncLocalStorage<Date | null>();

export const withLateness = <T>(dueAt: Date | null, fn: () => Promise<T>) => storage.run(dueAt, fn);

export const lateSince = () => storage.getStore() ?? null;

/** Why a message to a person that is this late isn't sent: what the owner reads in its place. */
export const MISSED = 'Missed: the workspace was closed when this was due';
