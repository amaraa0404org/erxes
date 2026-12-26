/** The header that names a new connection. */
export const ID_HEADER = 'x-live-id';

/** The header with the run of core (`LiveHub.run`) that let it in. */
export const RUN_HEADER = 'x-live-run';

/** One message, and the connections it goes to. */
export type Told = [message: string, ids: string[]];

/** Connections core ended, once it had told them everything until `at`. */
export interface Ended {
  at: number;
  ids: string[];
}

/** What core calls of `Live` (`./worker.ts`). */
export interface LiveRoom {
  fetch: (request: Request) => Promise<Response>;
  /** Sends the messages in order, then closes the ended ones: their browsers open others. */
  tell: (told: Told[], ended: Ended) => Promise<void>;
  /**
   * This run of core still serves these. Answers which are here. Any other one it let in is closed,
   * and so are those of the runs before it, which serve nobody any more.
   */
  keep: (run: string, ids: string[]) => Promise<string[]>;
}
