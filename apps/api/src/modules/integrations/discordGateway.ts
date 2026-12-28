import { serverState } from '~/lib/serverState';
import { logger } from '~/logger';
import { discordSessions, REFRESH_MS } from './discordSessions';
import { loadDiscordTargets, publishDiscord } from './discordTargets';

const log = logger.child({ component: 'discord-gateway' });

/**
 * Node's Discord sessions: every API server keeps its own. On Workers `erxes-discord` does
 * (`src/worker/discord`).
 */
class DiscordGateway {
  private readonly sessions = discordSessions({
    loadTargets: loadDiscordTargets,
    publish: publishDiscord,
    log,
  });
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  start() {
    this.stopped = false;
    this.tick();
  }

  private tick() {
    this.sessions
      .refresh()
      .catch((error: unknown) => {
        log.error({ err: error }, 'discord gateway: refresh failed');
      })
      .finally(() => {
        if (this.stopped) return;

        this.timer = setTimeout(() => this.tick(), REFRESH_MS);
        this.timer.unref();
      });
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.sessions.close();
  }
}

/** This server's gateway sessions. */
export const discordGateway = serverState(() => new DiscordGateway());
