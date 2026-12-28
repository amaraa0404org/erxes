import { schema, withSystem } from '@erxes/core-db';
import { and, eq, exists, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { inOrder } from '~/lib/sequence';
import { bindings } from '~/lib/platform';
import { logger } from '~/logger';
import { openOrg } from '~/modules/plans/standing';
import { runsElsewhere, withHarness } from './host';
import { agentByName } from './names';
import { StorageBusy } from './storage';

/** How often the sweep runs (`agents.recover` in `lib/maintenance.ts`): it opens sleeps due before the next one. */
const SWEEP_MS = 60_000;

/** Task states that can run now, or once the tasks they wait for end. */
const LIVE = ['pending', 'running', 'waiting'] as const;

const log = logger.child({ component: 'agents' });

/**
 * Storages no server runs, their lease free or expired, with a task that can run now or wakes before
 * the next sweep: what a restart, a crash or the closing of the organisation cut off. Read across
 * open organisations.
 */
const unfinished = () =>
  withSystem('agents: recovery', (tx) => {
    const { agentDurableMetadata: metadata, agentTasks: tasks } = schema;
    const dueBy = Date.now() + SWEEP_MS;

    return tx
      .select({ orgId: metadata.orgId, storageKey: metadata.storageKey })
      .from(metadata)
      .where(
        and(
          or(isNull(metadata.leaseOwner), lt(metadata.leaseUntil, sql`now()`)),
          openOrg(metadata),
          exists(
            tx
              .select({ id: tasks.id })
              .from(tasks)
              .where(
                and(
                  eq(tasks.storageKey, metadata.storageKey),
                  or(
                    inArray(tasks.status, LIVE),
                    and(
                      eq(tasks.status, 'sleeping'),
                      sql`(${tasks.record}::jsonb #>> '{state,until}')::bigint <= ${dueBy}`,
                    ),
                  ),
                ),
              ),
          ),
        ),
      );
  });

/** A stored conversation: `storageKey` is `<agent>:<key>`. */
type Conversation = Awaited<ReturnType<typeof unfinished>>[number];

/** Opens the conversation on this server, which resumes its tasks; it closes again once they are done. */
const resumeAgent = async ({ orgId, storageKey }: Conversation) => {
  const split = storageKey.indexOf(':');
  const agent = split > 0 ? agentByName(storageKey.slice(0, split)) : undefined;

  if (!agent) {
    log.warn({ storageKey }, 'agents: no registered agent runs this unfinished conversation');

    return false;
  }

  try {
    await withHarness(agent, { orgId, key: storageKey.slice(split + 1) }, async () => undefined);

    return true;
  } catch (error) {
    // Another server took it since the read.
    if (!(error instanceof StorageBusy))
      log.warn({ err: error, storageKey }, 'agents: could not resume a conversation');

    return false;
  }
};

/** Resumes here every conversation a restart or a crash left unfinished. */
const recoverHere = async () => {
  const resumed: string[] = [];

  await inOrder(await unfinished(), async (conversation) => {
    if (await resumeAgent(conversation)) resumed.push(conversation.storageKey);
  });

  if (resumed.length)
    log.info({ storageKeys: resumed }, 'agents: resumed unfinished conversations');

  return resumed;
};

/**
 * Resumes unfinished conversations where agents run: a job of a Worker has the background core do
 * it, as an agent would end with the job. Returns the storage keys it resumed.
 */
export const recoverAgents = async (): Promise<string[]> =>
  runsElsewhere() ? ((await bindings().recoverAgents?.()) ?? []) : recoverHere();
