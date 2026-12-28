import { z } from 'zod';
import type { CoreEnv } from '~/worker/bindings';

/** The deploys a test made, as every Worker of the test hears of them. */
export const ToldDeploys = z.object({
  /** When each was; the last one runs. */
  times: z.array(z.string()).min(1),
  /** Whether Cloudflare starts every agent on the new code at once: else an open one goes on. */
  isAtOnce: z.boolean(),
  /** What the doorbell does when an agent tells it that it is open. */
  doorbell: z.literal(['answers', 'fails', 'hangs']),
});

export type TestDeploys = z.output<typeof ToldDeploys>;

/** What a Worker knows before the front (`./workerFront.entry.ts`) tells it. */
export const UNTOLD: TestDeploys = {
  times: [new Date(0).toISOString()],
  isAtOnce: false,
  doorbell: 'answers',
};

const Namespace = z.custom<CoreEnv['AGENT']>();

/**
 * One namespace of agents over all deploys, as on Cloudflare: each is on the code of the newest,
 * unless it was open already when that came. `bound` has each deploy's as `AGENT_<index>`.
 */
export const agentsOf = (
  bound: Record<string, unknown>,
  told: () => TestDeploys,
): CoreEnv['AGENT'] => ({
  getByName: (name, options) => {
    const on = (deploy: number) =>
      Namespace.parse(bound[`AGENT_${deploy}`]).getByName(name, options);

    const current = async () => {
      const { times, isAtOnce } = told();
      const newest = times.length - 1;

      if (isAtOnce) return { agent: on(newest) };

      const older = await Promise.all(
        Array.from({ length: newest }, async (_, deploy) => (await on(deploy).tell([])).active),
      );

      const open = older.findLastIndex((active) => active > 0);

      return { agent: on(open < 0 ? newest : open) };
    };

    return {
      submitMessage: async (...args) => (await current()).agent.submitMessage(...args),
      stop: async () => (await current()).agent.stop(),
      close: async () => (await current()).agent.close(),
      resume: async () => (await current()).agent.resume(),
      tell: async (signals) => (await current()).agent.tell(signals),
      beginAgain: async (heard) => (await current()).agent.beginAgain(heard),
      fetch: async (request) => (await current()).agent.fetch(request),
    };
  },
});
