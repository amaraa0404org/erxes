import type { Guest } from '~/modules/live/guests';
import type { Known } from '~/modules/live/recent';
import type { LiveSignal } from '~/modules/live/signals';
import type { Checked, Heard } from '~/modules/live/stream';

/** The room (`Live`) a guest's stream is in: one for each organisation, and one for each person. */
export const roomOf = (guest: Guest) =>
  guest.kind === 'member' ? `org:${guest.orgId}` : `person:${guest.accountId}`;

/** What a guest hears of, as `keysOfSignal` names it. */
const keysOfGuest = (guest: Guest) =>
  guest.kind === 'member'
    ? [`org:${guest.orgId}`]
    : [
        `person:${guest.accountId}`,
        `email:${guest.emailHash}`,
        ...Object.entries(guest.members).flatMap(([orgId, userId]) => [
          `standing:${orgId}`,
          `member:${orgId}:${userId}`,
        ]),
      ];

/** What anyone in a room hears of, in one order: the doorbell finds the room under each. */
export const keysOf = (guests: Guest[]) => [...new Set(guests.flatMap(keysOfGuest))].toSorted();

/** Under which keys a signal is heard; none for one that is no browser's business. */
export const keysOfSignal = (signal: LiveSignal) => {
  const { o, k } = signal;

  if (k === 'agent-stop' || k === 'agent-evict') return [];

  if (k === 'person')
    return [
      ...(signal.a === null ? [] : [`person:${signal.a}`]),
      ...(signal.e === null ? [] : [`email:${signal.e}`]),
    ];

  if (k === 'standing') return [`org:${o}`, `standing:${o}`];

  if (k === 'topic' && signal.t === 'inbox')
    return [`org:${o}`, ...(signal.u ?? []).map((userId) => `member:${o}:${userId}`)];

  return [`org:${o}`];
};

/** What the doorbell answers a room: how it hears now, and what the room's newest browser missed. */
export interface Watched extends Heard {
  /** Null when nobody can say. */
  missed: LiveSignal[] | null;
}

/** What rooms call of the doorbell (`Doorbell`). Both may be called again at any time. */
export interface RoomWatcher {
  /** Tells the room what is heard under `keys` from now on, and answers what was since `known`. */
  watchRoom: (name: string, keys: string[], known: Known | null) => Promise<Watched>;
  unwatchRoom: (name: string) => Promise<void>;
}

/** How many streams a room still holds: with none the doorbell forgets it. */
interface Held {
  active: number;
}

/** A guest core let in, who comes to their room. */
export interface Ticket {
  guest: Guest;
  known: Known;
  /** The most streams the room may hold, and each guest in it. */
  limits: { room: number; guest: number };
}

/** The header that names an opened WebSocket (`LiveRoom.open`). */
export const SOCKET_HEADER = 'x-live-socket';

/** What core and the doorbell call of a room (`Live`). */
export interface LiveRoom {
  /** Opens a guest's WebSocket, and answers its id; null when the room or the guest has enough. */
  open: (ticket: Ticket) => Promise<string | null>;
  /** Hands out the browser's end of the one `SOCKET_HEADER` names: only an answer can carry it. */
  fetch: (request: Request) => Promise<Response>;
  tell: (signals: LiveSignal[]) => Promise<Held>;
  /** The doorbell heard nothing for a while, so everyone refetches; or it hears nothing now, and they poll. */
  beginAgain: (heard: Heard) => Promise<Held>;
}

export interface LiveRooms {
  getByName: (name: string, options?: { locationHint?: string }) => LiveRoom;
}

/** The room of this name, near the doorbell: Cloudflare starts an object near its first caller. */
export const roomNamed = (
  { LIVE, CORE_LOCATION }: { LIVE: LiveRooms; CORE_LOCATION?: string | undefined },
  name: string,
) => LIVE.getByName(name, CORE_LOCATION ? { locationHint: CORE_LOCATION } : {});

/** What rooms call of core (`LiveAuth`). */
export interface GuestChecks {
  recheck: (guests: Guest[]) => Promise<Checked[]>;
}
