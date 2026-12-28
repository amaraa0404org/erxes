import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { configure, createRegistry, Harness } from '@earendil-works/pi-durable';
import { withOrg } from '@erxes/core-db';
import { config } from '~/config';
import { logger } from '~/logger';
import { requireOpen } from '~/modules/plans/standing';
import { type Agent, type AgentScope, type NamedAgent, READ_ONLY_SETUP } from './agent';
import { openAgentStorage } from './storage';
import { usageHook } from './usage';

const log = logger.child({ component: 'agents' });

export const storageKeyOf = (agent: NamedAgent, key: string) => `${agent.name}:${key}`;

/** Opens the conversation's Harness; unless `readOnly`, on this server's lease of its storage. */
export const openHarness = async (agent: Agent, scope: AgentScope, readOnly: boolean) => {
  const storageKey = storageKeyOf(agent, scope.key);

  // Those open already are closed on the signal (`host.ts`).
  if (!readOnly) await withOrg(scope.orgId, requireOpen);

  const storage = await openAgentStorage(scope.orgId, storageKey, { readOnly });

  try {
    const served = readOnly ? null : await agent.setup(scope);
    const setup = served ?? READ_ONLY_SETUP;
    const registry = createRegistry();
    const { maxTurns } = config.agents;

    const usage = served && usageHook(scope, served.usedBy);

    setup.extensions.forEach((extension, index) => {
      registry.install(
        usage && index === 0
          ? { ...extension, hooks: [...(extension.hooks ?? []), usage] }
          : extension,
      );
    });

    const harness = await Harness.open(
      storage,
      {
        models: setup.models,
        registry,
        readOnly,
        ...(setup.settings ? { settings: setup.settings } : {}),
        conversationCreated: async (tx, conversation) => {
          if (maxTurns !== undefined) await configure(tx, conversation.id, { maxTurns });
        },
        onReport: (report) =>
          log.warn(
            { err: report.error, kind: report.kind, storageKey },
            'agents: the harness reported a failure',
          ),
      },
      BACKGROUND_CONTEXT,
    );

    if (!readOnly) {
      const root = await harness.root(
        BACKGROUND_CONTEXT,
        setup.agent ? { agent: setup.agent } : {},
      );

      const current = await root.agent(BACKGROUND_CONTEXT);

      if (
        maxTurns === undefined &&
        setup.agent?.maxTurns === undefined &&
        current.maxTurns !== undefined
      )
        await root.configure({ maxTurns: null }, BACKGROUND_CONTEXT);

      // Goes on with what a restart or a crash cut off, whoever opens it: the lease is this server's.
      harness.resume();
    }

    return { harness, shouldReopen: setup.shouldReopen };
  } catch (error) {
    await storage.close(BACKGROUND_CONTEXT).catch(() => undefined);
    throw error;
  }
};
