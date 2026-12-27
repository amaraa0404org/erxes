import type { ServerResponse } from 'node:http';
import { ORPCError } from '@orpc/server';

/** What a caller from outside gets of a closed organisation (`requireOpenDoor`). */
const CLOSED = new Map<string, 'paused' | 'deleted'>([
  ['WORKSPACE_PAUSED', 'paused'],
  ['WORKSPACE_GONE', 'deleted'],
]);

/** Whose closed door `error` is, by its own code: a paused organisation's, a deleted one's or none. */
export const closedDoorOf = (error: unknown) =>
  error instanceof ORPCError ? CLOSED.get(String(error.code)) : undefined;

const closed = new WeakMap<ServerResponse, string>();

/** Notes that `res` answers with a closed door, for the request's log line. */
export const answersClosed = (res: ServerResponse, error: unknown) => {
  if (error instanceof ORPCError && closedDoorOf(error)) closed.set(res, String(error.code));
};

/** The code of the closed door `res` answered with: its 503 is an answer, not a failure of ours. */
export const closedCodeOf = (res: ServerResponse) => closed.get(res);
