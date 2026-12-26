import { once } from 'node:events';
import type { DurableObjectState } from 'cloudflare:workers';
import { RUN_HEADER } from '~/live/room';
import { inOrder } from '~/lib/sequence';
import { logger } from '~/logger';
import { liveHub } from '~/modules/live/hub';
import { isFull } from '~/modules/live/listen';
import { askToJoin } from '~/modules/live/openStream';
import { KEEP_MS, serveRoom } from './liveRoom';

/** Rooms asked at once: this core has other work too. */
const KEPT_AT_ONCE = 20;

/** How long a new core waits to hear live updates, before it takes over the rooms without. */
const LISTEN_MS = 5000;

/** Under these keys the object of the background core keeps the names of its rooms. */
const KEPT = 'live:';

const log = logger.child({ component: 'live' });

type Storage = DurableObjectState['storage'];

/** The names outlive this core, so the next one finds the rooms. A replaced core can't write them. */
const note = (work: Promise<unknown>) =>
  void work.catch((error: unknown) => {
    log.warn({ err: error }, 'live updates: could not note the rooms');
  });

/**
 * The background core's side of browsers' WebSockets: it decides who may listen and says what they
 * hear. The connections themselves are in rooms (`Live`, `src/live/worker.ts`), which sleep.
 */
export const liveRooms = (ask: (request: Request) => Promise<Response>, storage: Storage) => {
  const hub = liveHub();
  const rooms = new Map<string, ReturnType<typeof serveRoom>>();
  /** How often a room was lost. */
  let losses = 0;

  /** What a browser hears as its server's name. After a loss, what it says it knows counts no more. */
  const runNow = () => `${hub.run}/${losses}`;

  const roomOf = (name: string) => {
    const known = rooms.get(name);

    if (known) return known;

    const room = serveRoom(name, {
      run: hub.run,
      onLost: () => {
        losses += 1;
      },
    });

    rooms.set(name, room);
    note(storage.put(`${KEPT}${name}`, true));

    return room;
  };

  const keep = async (name: string) => {
    const room = rooms.get(name);

    if (!(await room?.keep()) || !room?.isEmpty()) return;

    rooms.delete(name);
    note(storage.delete(`${KEPT}${name}`));
  };

  const keepAll = () => {
    const names = [...rooms.keys()];
    const rounds = Array.from({ length: Math.ceil(names.length / KEPT_AT_ONCE) });

    return inOrder(rounds, (_, round) =>
      Promise.all(names.slice(round * KEPT_AT_ONCE, (round + 1) * KEPT_AT_ONCE).map(keep)),
    );
  };

  const timer = setInterval(() => void keepAll(), KEEP_MS);

  /**
   * Takes over the rooms of the core before this one, which told nobody that it stopped: their
   * browsers hear nothing until they connect anew.
   */
  const takeOver = async () => {
    const names = [...(await storage.list({ prefix: KEPT })).keys()];

    if (names.length === 0) return;

    if (!hub.connected)
      await once(hub, 'state', { signal: AbortSignal.timeout(LISTEN_MS) }).catch(() => null);

    names.forEach((key) => roomOf(key.slice(KEPT.length)));
    await keepAll();
  };

  note(takeOver());

  const letIn = (request: Request, name: string, id: string) => {
    const run = runNow();

    return askToJoin(
      {
        run,
        join: (admitted, res) => {
          roomOf(name).expect(id, admitted);
          res.setHeader(RUN_HEADER, hub.run);
          res.status(204).end();
        },
      },
      () => ask(request),
    );
  };

  return {
    /** Answers a WebSocket's request: 204 when it may listen, else core's refusal. */
    admit: async (request: Request, name: string, id: string) => {
      // Full: refused before core is asked anything, as this core has jobs to run.
      if (hub.isReplaced || isFull()) return new Response(null, { status: 503 });

      const answer = await letIn(request.clone(), name, id);

      if (answer.status !== 429) return answer;

      // Some of the open ones may have closed since the room was last asked.
      await keep(name);

      return letIn(request, name, id);
    },
    /** The connection is there. */
    begin: (name: string, id: string) => roomOf(name).begin(id),
    /** Whether it serves no browser. */
    isEmpty: () => [...rooms.values()].every((room) => room.isEmpty()),
    /** Has every browser connect anew: this core serves nobody any more. */
    stop: () => {
      clearInterval(timer);
      rooms.forEach((room, name) => {
        room.close();
        note(storage.delete(`${KEPT}${name}`));
      });
      rooms.clear();
    },
  };
};

export type LiveRooms = ReturnType<typeof liveRooms>;
