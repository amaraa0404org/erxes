import { liveHub } from '~/modules/live/hub';
import { askToJoin } from '~/modules/live/openStream';
import { KEEP_MS, serveRoom } from './liveRoom';

/** Longer than a room holds connections nobody keeps. */
const LOST_MS = 120_000;

/** The request without what its browser says it knows. */
const knowingNothing = (request: Request) => {
  const url = new URL(request.url);

  url.searchParams.delete('since');

  return new Request(url, request);
};

/**
 * The background core's side of browsers' WebSockets: it decides who may listen and says what they
 * hear. The connections themselves are in rooms (`Live`, `src/live/worker.ts`), which sleep.
 */
export const liveRooms = (ask: (request: Request) => Promise<Response>) => {
  const rooms = new Map<string, ReturnType<typeof serveRoom>>();
  /** When a room was last lost: its browsers may not have heard what they were told. */
  const lost = new Map<string, number>();

  const roomOf = (name: string) => {
    const known = rooms.get(name);

    if (known) return known;

    const room = serveRoom(name, () => {
      lost.set(name, Date.now());
      rooms.delete(name);
    });

    rooms.set(name, room);

    return room;
  };

  const keep = async (name: string) => {
    const room = rooms.get(name);

    await room?.keep();

    if (room?.isEmpty()) rooms.delete(name);
  };

  const timer = setInterval(() => void Promise.all([...rooms.keys()].map(keep)), KEEP_MS);

  const letIn = (request: Request, name: string, id: string) => {
    const isLost = Date.now() - (lost.get(name) ?? 0) < LOST_MS;

    return askToJoin(
      (admitted, res) => {
        roomOf(name).expect(id, admitted);
        res.status(204).end();
      },
      () => ask(isLost ? knowingNothing(request) : request),
    );
  };

  return {
    /** Answers a WebSocket's request: 204 when it may listen, else core's refusal. */
    admit: async (request: Request, name: string, id: string) => {
      if (liveHub().isReplaced) return new Response(null, { status: 503 });

      const answer = await letIn(request.clone(), name, id);

      if (answer.status !== 429) return answer;

      // Some of the open ones may have closed since the room was last asked.
      await keep(name);

      return letIn(request, name, id);
    },
    /** The connection is there. */
    begin: (name: string, id: string) => rooms.get(name)?.begin(id),
    /** Has every browser connect anew: this core serves nobody any more. */
    stop: () => {
      clearInterval(timer);
      rooms.forEach((room) => room.close());
      rooms.clear();
    },
  };
};

export type LiveRooms = ReturnType<typeof liveRooms>;
