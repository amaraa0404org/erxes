import { DurableObject } from 'cloudflare:workers';
import type { AgentObject } from '~/modules/agents/agentObject';
import type { LiveSignal } from '~/modules/live/signals';
import type { Heard } from '~/modules/live/stream';
import { loaded } from '../failedStart';
import { type AgentCalls, conversationOf } from './agentRooms';
import type { AgentWork } from './agentWork';

/**
 * Runs one conversation of an agent (`objectName`), and nothing else: one that hangs, or takes all
 * memory, leaves every other be. Requests and jobs hand it messages, and the browser that shows the
 * conversation follows it through core's Worker. What it does is in Postgres as it goes, so one that
 * starts anew goes on where the last one was.
 *
 * It holds a few connections to Postgres while the conversation is open, and none after. An alarm
 * keeps it running meanwhile.
 */
export class Agent extends DurableObject implements AgentCalls {
  private work: AgentWork | null = null;

  protected async worked() {
    // Core's modules take longer to load than a Worker may take to start.
    const { agentWork } = await loaded(() => import('./agentWork'));

    this.work ??= agentWork(conversationOf(this.ctx.id.name), this.ctx.storage);

    return this.work;
  }

  /** What is open here: without it a call that ends or changes something has nothing to do. */
  private opened() {
    return this.work?.isOpen() ? this.work : null;
  }

  /** The tick: Cloudflare calls it at the time `setAlarm` was given. */
  async alarm() {
    await (await this.worked()).tick();
  }

  async submitMessage(...args: Parameters<AgentObject['submitMessage']>) {
    return (await this.worked()).submitMessage(...args);
  }

  /** Follows the conversation (`agentObject.watch`): the only requests that come here. */
  override async fetch(request: Request) {
    const [work, asked] = await Promise.all([this.worked(), request.json()]);

    return work.watch(asked, request.signal);
  }

  /** Has it go on with the tasks it has left, and answers at once. */
  async resume() {
    await this.ctx.storage.setAlarm(Date.now());
  }

  async stop() {
    await this.opened()?.stop();
  }

  async close() {
    await this.opened()?.close();
  }

  async tell(signals: LiveSignal[]) {
    return (await this.work?.tell(signals)) ?? { active: 0 };
  }

  async beginAgain(heard: Heard) {
    return (await this.work?.beginAgain(heard)) ?? { active: 0 };
  }
}
