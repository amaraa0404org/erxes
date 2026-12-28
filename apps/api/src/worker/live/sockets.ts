import type { StreamMessage } from '@erxes/core-contract';
import type { Guest } from '~/modules/live/guests';
import { log } from './log';

/** Closes a WebSocket that nobody needs any more. */
export const DONE = 1000;

/** Closes a WebSocket whose browser is gone, or that can't be served. */
export const LOST = 1013;

/** What Cloudflare keeps with a WebSocket while its room sleeps. A deploy closes them all. */
export interface Kept {
  guest: Guest;
  openedAt: number;
  /** The doorbell's run it was last told (`hello`); null while it polls. */
  run: string | null;
  /**
   * How many signals said that the person's workspaces may be others, since core was last asked: 0
   * once it was. The room may sleep or end in between.
   */
  unsure: number;
}

export type RoomSocket = HeldWebSocket<Kept>;

export const isOpen = ({ readyState }: RoomSocket) => readyState === WebSocket.OPEN;

export const keep = (socket: RoomSocket, change: Partial<Kept>) => {
  try {
    socket.serializeAttachment({ ...socket.deserializeAttachment(), ...change });
  } catch (error) {
    // Someone with hundreds of workspaces who was let into some more.
    log.warn({ err: error }, 'more than fits with a stream: it ends');
    socket.close(LOST);
  }
};

export const say = (socket: RoomSocket, message: StreamMessage) => {
  // One that is closing hears no more: sending to it fails.
  if (!isOpen(socket)) return;

  if (message.event === 'hello')
    keep(socket, { run: message.data.mode === 'live' ? message.data.run : null });

  socket.send(JSON.stringify(message));
};
