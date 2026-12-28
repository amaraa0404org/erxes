import { setTimeout as sleep } from 'node:timers/promises';
import { DurableObject, type DurableObjectState } from 'cloudflare:workers';
import type { AppEvent } from '@erxes/plugin-sdk/integrations';
import {
  discordSessions,
  type DiscordTarget,
  REFRESH_MS,
} from '~/modules/integrations/discordSessions';
import { callsOf } from '../calls';
import { tickWatch } from '../tick';
import type { DiscordEnv } from './bindings';
import { log } from './log';

/** How often, and how far apart, a message is handed to core: a deploy may cut a call off. */
const TRIES = 4;

const TRY_AGAIN_MS = 1000;

/** How long what it last heard of core counts. */
const FRESH_MS = 2 * REFRESH_MS;

/** A message has no attempt to end: only this object's own end refuses its call. */
const always = new AbortController().signal;

/**
 * Keeps Discord's connections on Workers, one for each bot that something listens on, and hands core
 * what they hear (`DiscordBridge`). It has no connection to Postgres and none of core's code, so one
 * that breaks leaves everything else be.
 *
 * An alarm keeps it running while a bot is connected. Without one it sleeps, and cron asks every
 * minute whether something listens now.
 */
export class Discord extends DurableObject {
  /** The look at who listens that is under way. */
  private following: Promise<void> | null = null;
  /** When core last said who listens. */
  private followedAt = 0;
  /** Whether another copy runs instead, as far as this one knows (`end`). */
  private hasEnded = false;
  /** Notices that it ticks no more. */
  private readonly nextTick = tickWatch();
  private readonly calls = callsOf(() => this.tickIn(0));
  private readonly sessions: ReturnType<typeof discordSessions>;

  constructor(
    ctx: DurableObjectState,
    private readonly bound: DiscordEnv,
  ) {
    super(ctx, bound);
    this.sessions = discordSessions({
      loadTargets: () => bound.CORE.loadTargets(),
      publish: (targets, event) => this.publish(targets, event),
      log,
      gatewayUrl: bound.DISCORD_GATEWAY_URL,
    });
  }

  /** Sent again it is the same message: core publishes it once. */
  private async publish(targets: DiscordTarget[], event: AppEvent, tries = TRIES): Promise<void> {
    await this.calls.take(always);

    try {
      await this.bound.CORE.publish(targets, event);

      return;
    } catch (error) {
      if (tries <= 1) throw error;
    }

    await sleep(TRY_AGAIN_MS);
    await this.publish(targets, event, tries - 1);
  }

  /** Asks for a tick from background work, which waits for nothing. An ended copy asks for none. */
  private tickIn(ms: number) {
    if (this.hasEnded) return;

    this.ctx.storage.setAlarm(Date.now() + ms).catch((error: unknown) => {
      log.error({ err: error }, 'erxes-discord could not set its alarm');
    });
  }

  /** Connects the bots something listens on. With none left, and no message to hand over, it sleeps. */
  private async follow() {
    try {
      await this.sessions.refresh();
      this.followedAt = Date.now();
    } catch (error) {
      log.error({ err: error }, 'erxes-discord could not ask core who listens');
    }

    // The alarm is the other copy's.
    if (this.hasEnded) return;

    if (this.sessions.bots() === 0 && !this.calls.isWaiting()) {
      this.nextTick.stop();
      await this.ctx.storage.deleteAlarm();
    } else if ((await this.ctx.storage.getAlarm()) === null) this.tickIn(REFRESH_MS);
  }

  /**
   * Follows who listens (`following`). The tick itself is over once the next one is set, which may
   * come as soon as `calls` needs it.
   */
  private async tick() {
    this.hasEnded = false;
    this.nextTick.waitFor(() => this.end());

    const isWaiting = this.calls.renew();

    if (isWaiting || this.sessions.bots() > 0)
      await this.ctx.storage.setAlarm(Date.now() + (isWaiting ? 0 : REFRESH_MS));

    this.following ??= this.follow().finally(() => {
      this.following = null;
    });
  }

  /** Cloudflare runs another copy, which gets the alarms and has the bots connected. */
  private end() {
    this.hasEnded = true;
    this.calls.stop();
    this.sessions.close();
  }

  async alarm() {
    await this.tick();
  }

  /** Cron starts it, or keeps it running. */
  async wake() {
    await this.tick();
    await this.following;
  }

  /** Whether core says who listens, and how many bots are connected. */
  async health() {
    if (Date.now() - this.followedAt > FRESH_MS) await this.wake();

    return {
      running: Date.now() - this.followedAt <= FRESH_MS,
      sessions: this.sessions.open(),
    };
  }
}
