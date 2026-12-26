/** The header that names a new connection. */
export const ID_HEADER = 'x-live-id';

/** What core calls of `Live` (`./worker.ts`). */
export interface LiveRoom {
  fetch: (request: Request) => Promise<Response>;
  /** Sends messages, each to one connection. */
  tell: (told: [id: string, message: string][]) => Promise<void>;
  /** Closes these; their browsers open others. */
  end: (ids: string[]) => Promise<void>;
  /** Core still serves these. Answers which are here; any other one is closed. */
  keep: (ids: string[]) => Promise<string[]>;
}
