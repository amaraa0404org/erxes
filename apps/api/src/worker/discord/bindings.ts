import type { AppEvent } from '@erxes/plugin-sdk/integrations';
import type { DiscordTarget, ListeningTarget } from '~/modules/integrations/discordSessions';
import type { CoreEnv } from '../bindings';
import type { Objects } from '../objects';
import type { Discord } from './discord';

/** What `erxes-discord` calls of core (`DiscordBridge`). */
export interface DiscordCore {
  /** Each subscription something listens on, with its bot's token. */
  loadTargets: () => Promise<ListeningTarget[]>;
  publish: (targets: DiscordTarget[], event: AppEvent) => Promise<void>;
}

/** What wrangler.discord.jsonc binds to `erxes-discord`. */
export interface DiscordEnv extends Pick<CoreEnv, 'CORE_LOCATION' | 'VERSION'> {
  DISCORD: Objects<Discord>;
  /** Core's `DiscordBridge`. */
  CORE: DiscordCore;
  /** Discord's gateway, where a test has one of its own. */
  DISCORD_GATEWAY_URL?: string;
}
