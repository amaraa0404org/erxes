import { DurableObject } from 'cloudflare:workers';
import type { HandMessage } from '~/modules/agents/agentRun';
import { announce, readDeploys, type Word } from './deploys';

/**
 * The background core that ran Discord and every agent before they had objects of their own
 * (`./discord`, `./agents`). It does no work any more. What is left tells the one of the deploy
 * before that another deploy runs, so that it ends: that one asks the object named `deploys` every
 * half minute, and cron has it know this deploy.
 */
export class Core extends DurableObject {
  /** Notes which deploy runs (`announce`): only the one named `deploys` is asked. */
  announce(word: Word) {
    return announce(this.ctx.storage, word);
  }

  /** Which deploys there are: only the one named `deploys` is asked. */
  deploys() {
    return readDeploys(this.ctx.storage);
  }

  /** No agent works in it. The one of the deploy before takes messages for those that still do. */
  async takeMessage(..._message: Parameters<HandMessage>): ReturnType<HandMessage> {
    return null;
  }

  /** The tick one of the deploy before had set: none follows. */
  async alarm() {
    await this.ctx.storage.deleteAlarm();
  }
}
