import type { CoreEnv } from '../bindings';
import type { GuestChecks, RoomWatcher } from './rooms';

/**
 * What wrangler.live.jsonc binds to `erxes-live`. Neither is there in its first deploy, which core
 * and the doorbell need before they can be bound to it (deploy/README.md).
 */
export interface LiveEnv extends Pick<CoreEnv, 'CORE_LOCATION'> {
  DOORBELL?: { getByName: (name: string, options?: { locationHint?: string }) => RoomWatcher };
  /** Core's `LiveAuth`. */
  AUTH?: GuestChecks;
}
