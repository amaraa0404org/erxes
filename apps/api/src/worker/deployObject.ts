import { DurableObject, env } from 'cloudflare:workers';
import { isSettled, readName } from './cores';
import { announce, readDeploys, type Word } from './deploys';
import { Home } from './places';

/** How long nothing may call an object before it stops. */
const QUIET_MS = 1000;

/** How long an announced call (`expectCall`) may take to arrive. */
const EXPECT_MS = 5000;

/**
 * An object of a deploy: which code it runs, which object has its role, and when it stops to start
 * anew on the code of its deploy.
 */
export abstract class DeployObject extends DurableObject {
  protected readonly name = readName(this.ctx.id.name);
  /** The deploy whose code it runs: for a while after a deploy, not always the one it is of. */
  protected readonly deploy = env.VERSION.timestamp;
  protected readonly hasOwnCode = this.name.deploy === this.deploy;
  /** Knows which object has this one's role. */
  protected readonly home = new Home(this.ctx.storage, this.ctx.id.name ?? '');
  /** How many calls it answers now. */
  private calls = 0;
  private stopping: NodeJS.Timeout | undefined;
  /** When a call was last announced. */
  private expected = 0;

  /** Whether it must not stop, though nothing calls it. */
  protected abstract isWorking(): Promise<boolean>;

  protected beginCall() {
    clearTimeout(this.stopping);
    this.stopping = undefined;
    this.calls += 1;
  }

  protected endCall() {
    this.calls -= 1;

    if (this.shouldStop()) this.stopOnceQuiet();
  }

  /**
   * On another deploy's code long after its own deploy, as right after a rollback. Before that the
   * callers know better: they have it stop (`startAnew`) once they call another one.
   */
  protected shouldStop() {
    return !this.hasOwnCode && this.name.deploy !== null && isSettled(this.name.deploy);
  }

  /**
   * Stops it once nothing has called it for a moment and no agent works in it: Cloudflare starts it
   * anew on the code it has by then.
   */
  protected stopOnceQuiet() {
    this.stopping ??= setTimeout(() => void this.stopIfQuiet(), QUIET_MS);
  }

  private async stopIfQuiet() {
    this.stopping = undefined;

    const isWorking = await this.isWorking();

    if (isWorking || Date.now() - this.expected < EXPECT_MS) this.stopOnceQuiet();
    else if (this.calls === 0) this.ctx.abort('it starts anew on the code of its deploy');
  }

  /** Announces a call: it doesn't stop before that arrives. */
  expectCall() {
    this.expected = Date.now();

    return Promise.resolve();
  }

  /** Has it start on the code of its deploy, once nothing calls it. */
  startAnew() {
    if (!this.hasOwnCode) this.stopOnceQuiet();

    return Promise.resolve();
  }

  /**
   * The object that has this one's role: itself, or a spare nearer to Postgres. The first call has
   * it looked for, also when that one stops waiting, unless it says not to look.
   */
  async place(mayLook = true) {
    this.beginCall();

    try {
      return await this.home.place(mayLook);
    } finally {
      this.endCall();
    }
  }

  /** How many milliseconds a question to Postgres takes from here. */
  async distance() {
    const { distance } = await import('./distance');

    return distance();
  }

  /** Notes which deploy runs (`announce`): only the one named `deploys` is asked. */
  announce(word: Word) {
    return announce(this.ctx.storage, word);
  }

  /** Which deploys there are: only the one named `deploys` is asked. */
  deploys() {
    return readDeploys(this.ctx.storage);
  }
}
