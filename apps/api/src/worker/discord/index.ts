import { objectNamed } from '../objects';
import { sideWorker } from '../sideWorker';
import type { DiscordEnv } from './bindings';

export { Discord } from './discord';

/** The Worker of Discord's connections. */
export default sideWorker(
  ({ DISCORD, CORE_LOCATION }: DiscordEnv) => objectNamed(DISCORD, 'discord', CORE_LOCATION),
  { running: false, sessions: 0 },
);
