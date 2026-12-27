import { logger } from '~/logger';
import { liveHub, type LiveSignal } from '~/modules/live/hub';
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
  isHeld: boolean;
  until: number;
}

/** What a core says when it asks for live updates. */
export interface Asks {
  role: string;
  /** Whether it stays awake (`Core.isHeld`), rather than answer one call and sleep again. */
  isHeld: boolean;
}

/**
 * Sends what the background core hears on its LISTEN connection to the cores with someone to tell.
 * They ask again every `FOLLOW_MS`, so one that stopped is soon left out, and a relay that started
 * anew soon knows them all. Cores follow the background core of their own deploy.
 */
export const startRelay = () => {
  const id = crypto.randomUUID();
  const followers = new Map<string, Follower>();
  const hub = liveHub();

  const tell = (say: (core: Core) => Promise<void>, orgId?: string) => {
    for (const [role, follower] of followers) {
      if (follower.until < Date.now()) followers.delete(role);
      else if (!orgId || !follower.orgId || follower.orgId === orgId)
        say(follower.core).catch((error: unknown) => {
          log.warn({ err: error, core: role }, 'live updates: a core did not take one');
          followers.delete(role);
        });
    }
  };

  hub.on('signal', (signal: LiveSignal, payload: string) =>
    tell((core) => core.liveSignal(payload), signal.o),
  );
  hub.on('state', (connected: boolean) => tell((core) => core.liveState(connected)));
  hub.on('resync', () => tell((core) => core.liveMissed()));
  hub.on('moved', () => tell((core) => core.replace()));

  return {
    /** Sends a core updates for a while. A new `relay`: it may have missed some. */
    follow: ({ role, isHeld }: Asks) => {
      followers.set(role, {
        core: coreNamed(role),
        orgId: orgOfCore(role),
        isHeld,
        until: Date.now() + 3 * FOLLOW_MS,
      });

      return { relay: id, connected: hub.connected, isReplaced: hub.isReplaced };
    },
    /** Whether another deploy runs now. */
    setReplaced: (isReplaced: boolean) => {
      if (hub.isReplaced !== isReplaced) hub.setReplaced(isReplaced);
    },
    /** Whether a core still hears from it. */
    isFollowed: () => [...followers.values()].some(({ until }) => until > Date.now()),
    /** The cores that stay awake now. */
    held: () =>
      [...followers].flatMap(([role, { isHeld, until }]) =>
        isHeld && until > Date.now() ? [role] : [],
      ),
  };
};

export type Relay = ReturnType<typeof startRelay>;

/**
 * Asks the background core for live updates, and answers which relay sends them: null when it can't
 * be reached, and browsers poll meanwhile.
 */
export const followRelay = async (asks: Asks, before: string | null) => {
  const hub = liveHub();

  try {
    const { relay, connected, isReplaced } = await coreNamed(BACKGROUND).follow(asks);

    hub.setConnected(connected);

    if (before && before !== relay) hub.missed();

    // Each time: a browser may have opened a stream here since.
    hub.setReplaced(isReplaced);

    return relay;
  } catch (error) {
    log.error({ err: error, core: asks.role }, 'live updates: the background core does not answer');
    hub.setConnected(false);

    return null;
  }
};
