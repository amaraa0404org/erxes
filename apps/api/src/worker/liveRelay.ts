import { logger } from '~/logger';
import { liveHub, type LiveSignal } from '~/modules/live/hub';
import { env } from 'cloudflare:workers';
import type { Core } from './core';
import { coreNamed } from './cores';
import { BACKGROUND, orgOfCore } from './route';

/** How often a core with something to update asks to go on getting updates. */
const FOLLOW_MS = 30_000;

const log = logger.child({ component: 'live' });

interface Follower {
  core: Core;
  /** The organisation whose signals it gets; null for all. */
  orgId: string | null;
  until: number;
}

/**
 * Sends what the background core hears on its LISTEN connection to the cores with someone to tell.
 * They ask again every `FOLLOW_MS`, so one that stopped is soon left out, and a relay that started
 * anew soon knows them all.
 */
export const startRelay = () => {
  const id = crypto.randomUUID();
  const followers = new Map<string, Follower>();
  const hub = liveHub();

  const tell = (say: (core: Core) => Promise<void>, orgId?: string) => {
    for (const [name, follower] of followers) {
      if (follower.until < Date.now()) followers.delete(name);
      else if (!orgId || !follower.orgId || follower.orgId === orgId)
        say(follower.core).catch((error: unknown) => {
          log.warn({ err: error, core: name }, 'live updates: a core did not take one');
          followers.delete(name);
        });
    }
  };

  hub.on('signal', (signal: LiveSignal, payload: string) =>
    tell((core) => core.liveSignal(payload), signal.o),
  );
  hub.on('state', (connected: boolean) => tell((core) => core.liveState(connected)));
  hub.on('resync', () => tell((core) => core.liveMissed()));

  return {
    /** Sends the core `name` updates for a while. A new `relay` means it may have missed some. */
    follow: (name: string) => {
      followers.set(name, {
        core: coreNamed(name),
        orgId: orgOfCore(name),
        until: Date.now() + 3 * FOLLOW_MS,
      });

      return { relay: id, connected: hub.connected, version: env.VERSION.timestamp };
    },
  };
};

export type Relay = ReturnType<typeof startRelay>;

/**
 * Asks the background core for live updates, and answers which relay sends them and the deploy it
 * runs: null when it can't be reached, and browsers poll meanwhile.
 */
export const followRelay = async (name: string, before: string | null) => {
  const hub = liveHub();

  try {
    const { relay, connected, version } = await coreNamed(BACKGROUND).follow(name);

    hub.setConnected(connected);

    if (before && before !== relay) hub.missed();

    return { relay, version };
  } catch (error) {
    log.error({ err: error, core: name }, 'live updates: the background core does not answer');
    hub.setConnected(false);

    return null;
  }
};
