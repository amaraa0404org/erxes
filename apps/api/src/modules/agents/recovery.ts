import { type Db, schema, withStorage, withSystem } from '@erxes/core-db';
import { and, eq, exists, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { inOrder } from '~/lib/sequence';
import { logger } from '~/logger';
import { openOrg } from '~/modules/plans/standing';
import { agentAway, type Conversation } from './agentHost';
import { withHarness } from './host';
import { agentByName } from './names';
import { StorageBusy } from './storage';

/** How often the sweep runs (`agents.recover` in `lib/maintenance.ts`): it opens sleeps due before the next one. */
const SWEEP_MS = 60_000;

/**
 * How many a sweep resumes. On Workers each is a call to its object, of which a job has 32. The
 * sweep picks at random, so none that can't be resumed keeps the others waiting.
 */
const PER_SWEEP = 24;

/** Task states that can run now, or once the tasks they wait for end. */
const LIVE = ['pending', 'running', 'waiting'] as const;

const log = logger.child({ component: 'agents' });

const { agentDurableMetadata: metadata, agentTasks: tasks } = schema;

/** Whether an open organisation's storage has a task that can run now or wakes before the next sweep. */
const isUnfinished = (tx: Db) =>
  and(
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
                sql`(${tasks.record}::jsonb #>> '{state,until}')::bigint <= ${Date.now() + SWEEP_MS}`,
              ),
            ),
          ),
        ),
    ),
  );

/**
 * Unfinished storages no server runs, their lease free or expired: what a restart, a crash or the
 * closing of the organisation cut off. Read across open organisations.
 */
const unfinished = () =>
  withSystem('agents: recovery', (tx) =>
    tx
      .select({ orgId: metadata.orgId, storageKey: metadata.storageKey })
      .from(metadata)
      .where(
        and(or(isNull(metadata.leaseOwner), lt(metadata.leaseUntil, sql`now()`)), isUnfinished(tx)),
      )
      .orderBy(sql`random()`)
      .limit(PER_SWEEP),
  );

/** Opens the conversation here, which resumes its tasks; it closes again once they are done. */
const resumeHere = async ({ orgId, storageKey }: Conversation) => {
  const split = storageKey.indexOf(':');
  const agent = split > 0 ? agentByName(storageKey.slice(0, split)) : undefined;

  if (!agent) {
    log.warn({ storageKey }, 'agents: no registered agent runs this unfinished conversation');

    return false;
  }

  await withHarness(agent, { orgId, key: storageKey.slice(split + 1) }, async () => undefined);

  return true;
};

const resumeAgent = async (conversation: Conversation) => {
  try {
    const away = agentAway(conversation);

    if (!away) return await resumeHere(conversation);

    await away.resume();

    return true;
  } catch (error) {
    // Another server took it since the read.
    if (!(error instanceof StorageBusy))
      log.warn(
        { err: error, storageKey: conversation.storageKey },
        'agents: could not resume a conversation',
      );

    return false;
  }
};

/** Resumes the conversation of the object that asks, when a restart left it unfinished. */
export const recoverAgent = async (conversation: Conversation) => {
  const { orgId, storageKey } = conversation;

  const [left] = await withStorage(orgId, storageKey, 'read committed', (tx) =>
    tx.select({ storageKey: metadata.storageKey }).from(metadata).where(isUnfinished(tx)),
  );

  return left ? resumeAgent(conversation) : false;
};

/**
 * Resumes the conversations a restart or a crash left unfinished: here, or on Workers each in its
 * own object. Returns the storage keys it resumed.
 */
export const recoverAgents = async (): Promise<string[]> => {
  const resumed: string[] = [];

  await inOrder(await unfinished(), async (conversation) => {
    if (await resumeAgent(conversation)) resumed.push(conversation.storageKey);
  });

  if (resumed.length)
    log.info({ storageKeys: resumed }, 'agents: resumed unfinished conversations');

  return resumed;
};
