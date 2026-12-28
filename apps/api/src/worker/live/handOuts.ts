import { LOST, type RoomSocket } from './sockets';

/** How long core may take to fetch a WebSocket it opened. */
const FETCH_MS = 10_000;

/** The browsers' ends of new WebSockets, until core fetches each: only an answer can carry one. */
export const handOuts = () => {
  const waiting = new Map<string, () => HeldWebSocket>();

  return {
    /** Answers the id it is fetched with. */
    put: (browser: HeldWebSocket, ours: RoomSocket) => {
      const id = crypto.randomUUID();

      const giveUp = setTimeout(() => {
        waiting.delete(id);
        ours.close(LOST);
      }, FETCH_MS);

      waiting.set(id, () => {
        clearTimeout(giveUp);
        waiting.delete(id);

        return browser;
      });

      return id;
    },
    take: (id: string) => waiting.get(id)?.(),
  };
};
