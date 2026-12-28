import type { StreamMessage } from '@erxes/core-contract';
import type { DurableObjectState } from 'cloudflare:workers';
import { vi } from 'vite-plus/test';
import { z } from 'zod';
import type { Guest, PersonGuest } from '~/modules/live/guests';
import type { Checked } from '~/modules/live/stream';
import type { LiveEnv } from '~/worker/live/bindings';
import { Live } from '~/worker/live/live';
import type { Watched } from '~/worker/live/rooms';
import type { Kept, RoomSocket } from '~/worker/live/sockets';

/** The room's end of a browser's WebSocket, as Cloudflare holds it. */
class HeldSocket extends EventTarget {
  readyState: number = WebSocket.OPEN;
  readonly said: StreamMessage[] = [];
  private kept = '';

  accept() {}

  send(message: string) {
    this.said.push(z.custom<StreamMessage>().parse(JSON.parse(message)));
  }

  close() {
    this.readyState = WebSocket.CLOSED;
  }

  serializeAttachment(kept: Kept) {
    this.kept = JSON.stringify(kept);
  }

  deserializeAttachment() {
    return z.custom<Kept>().parse(JSON.parse(this.kept));
  }
}

const heard = (run = 'one'): Watched => ({ mode: 'live', at: Date.now(), run, missed: null });

/** What Cloudflare has in its runtime, and Node hasn't. */
const stubSockets = (made: HeldSocket[]) => {
  vi.stubGlobal(
    'WebSocketPair',
    class {
      readonly 0 = new HeldSocket();
      readonly 1 = new HeldSocket();

      constructor() {
        made.push(this[1]);
      }
    },
  );
  vi.stubGlobal('WebSocketRequestResponsePair', vi.fn<() => void>());
};

/** A person's room, with what Cloudflare keeps while it sleeps, and core and the doorbell as told. */
export const roomOfPat = () => {
  const made: HeldSocket[] = [];
  const held: RoomSocket[] = [];
  const alarm: { at: number | null } = { at: null };

  stubSockets(made);

  const recheck = vi.fn<(guests: Guest[]) => Promise<Checked[]>>(async (guests) =>
    guests.map((guest) => (guest.kind === 'person' ? { members: guest.members } : {})),
  );

  const watchRoom = vi.fn<() => Promise<Watched>>(async () => heard());

  const ctx = z.custom<DurableObjectState>().parse({
    id: { name: 'person:pat' },
    storage: {
      getAlarm: async () => alarm.at,
      setAlarm: async (at: number) => {
        alarm.at = at;
      },
      deleteAlarm: async () => {
        alarm.at = null;
      },
    },
    acceptWebSocket: (socket: RoomSocket) => held.push(socket),
    getWebSockets: () => [...held],
    setWebSocketAutoResponse: () => {},
    getWebSocketAutoResponseTimestamp: () => new Date(),
  });

  const bound = z.custom<LiveEnv>().parse({
    DOORBELL: { getByName: () => ({ watchRoom, unwatchRoom: async () => {} }) },
    AUTH: { recheck },
  });

  const guest: PersonGuest = {
    kind: 'person',
    accountId: 'pat',
    emailHash: 'hash',
    sessionId: 'session',
    members: { acme: 'pat1' },
  };

  return {
    alarm,
    recheck,
    watchRoom,
    heard,
    /** The room as it wakes: Cloudflare starts it anew after its sleep. */
    wake: () => new Live(ctx, bound),
    enter: (room: Live) =>
      room.open({ guest, known: { since: 0, run: null }, limits: { room: 10, guest: 10 } }),
    /** What the newest browser heard, by event, with the topics that changed. */
    said: () =>
      (made.at(-1)?.said ?? []).map((message) =>
        message.event === 'changed' ? message.data.topics.join() : message.event,
      ),
    last: () => made.at(-1)?.said.at(-1),
  };
};
