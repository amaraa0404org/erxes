import type { AppEvent } from '@erxes/plugin-sdk/integrations';
import { withoutValues } from '@erxes/plugin-sdk/logger';
import type { DiscordTarget } from '~/modules/integrations/discordSessions';
import { loadDiscordTargets, publishDiscord } from '~/modules/integrations/discordTargets';
import { prepareCore } from './bindCore';
import { requestRunner } from './requests';
import { requestDb } from './tunnel';

const run = requestRunner({ database: () => requestDb('erxes-discord'), prepare: prepareCore });

/** Whoever asked logs what it throws, and a bot's token is nobody's to read there. */
const answered = async <T>(answer: () => Promise<T>) => {
  try {
    return await run(answer);
  } catch (error) {
    throw withoutValues(error);
  }
};

/** What `DiscordBridge` (`./index.ts`) does, each call with connections of its own. */
export const loadTargets = () => answered(loadDiscordTargets);

export const publish = (targets: DiscordTarget[], event: AppEvent) =>
  answered(() => publishDiscord(targets, event));
