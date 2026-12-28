import { objectNamed } from '../objects';
import { sideWorker } from '../sideWorker';
import type { DoorbellEnv } from './bindings';

export { Doorbell } from './doorbell';

/** The doorbell's Worker. */
export default sideWorker(
  ({ DOORBELL, CORE_LOCATION }: DoorbellEnv) => objectNamed(DOORBELL, 'doorbell', CORE_LOCATION),
  { running: false, jobs: null, heard: 0, rooms: 0, agents: 0 },
);
