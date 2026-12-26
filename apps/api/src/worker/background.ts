import type { BackgroundWork } from './backgroundWork';
import type { Relay } from './liveRelay';
import type { LiveRooms } from './liveRooms';

/** What the background core runs besides a server. */
export interface Background {
  relay: Relay;
  rooms: LiveRooms;
  work: BackgroundWork;
}
