import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { type Harness, ROOT_CONVERSATION_ID } from '@earendil-works/pi-durable';
import { eq, sql } from 'drizzle-orm';
import { type Db, inRequest, schema, withOrg } from '@erxes/core-db';
import { bindings } from '~/lib/platform';
import { inOrder, partsOf } from '~/lib/sequence';
import { serverState } from '~/lib/serverState';
import { logger } from '~/logger';
import { WorkspaceClosed } from '~/modules/jobs/jobs';
import { serverHub } from '~/modules/live/hub';
import type { LiveSignal } from '~/modules/live/signals';
import { requireOpen } from '~/modules/plans/standing';
import type { Agent, AgentScope, NamedAgent } from './agent';
import { openHarness, storageKeyOf } from './openHarness';
import { discardWorkspaceFiles } from './workspace/workspaceDoc';

/** How long a conversation nothing uses or runs stays open on this server. */
const IDLE_MS = 60_000;

const log = logger.child({ component: 'agents' });

interface Running {
  orgId: string;
  harness: Harness;
  holds: number;
  watchers: number;
  idle?: NodeJS.Timeout;
  stale?: boolean;
  closing?: Promise<void>;
  shouldReopen?: () => Promise<boolean>;
}

/** What this server runs, by storage key. It follows stops and changes other servers announce. */
const runningHere = serverState(() => {
  followSignals();

  return new Map<string, Promise<Running>>();
});

/**
 * Whether the caller is a Worker's request, which runs no agent: one outlives the request that
 * started it. The background Durable Object runs them (`submitMessage`).
 */
export const runsElsewhere = () => inRequest() && bindings().submitMessage !== undefined;

const running = () => (runsElsewhere() ? new Map<string, Promise<Running>>() : runningHere());

/** Whether a conversation is open on this server. */
export const runsAgents = () => running().size > 0;

const closeHarness = (storageKey: string, harness: Harness) =>
  harness.close(BACKGROUND_CONTEXT).catch((error: unknown) => {
    log.warn({ err: error, storageKey }, 'agents: could not close a conversation');
  });

const close = (storageKey: string, entry: Running) => {
  if (!entry.closing) {
    running().delete(storageKey);
    clearTimeout(entry.idle);
    entry.closing = closeHarness(storageKey, entry.harness);
  }

  return entry.closing;
};

const wakeOf = (storageKey: string, entry: Running) => {
  if (entry.closing) return null;

  try {
    return entry.harness.wake();
  } catch (error) {
    log.debug({ err: error, storageKey }, 'agents: harness already closed during wake check');
    entry.closing ??= Promise.resolve();

    return null;
  }
};

const closeWhenIdle = (storageKey: string, entry: Running) => {
  clearTimeout(entry.idle);
  entry.idle = setTimeout(() => {
    if (entry.closing || entry.holds > 0 || entry.watchers > 0) return;

    const wake = wakeOf(storageKey, entry);

    if (!wake) return;

    // A sleep due later than the next check closes too: the recovery sweep opens it when it is due.
    if (wake.active || (wake.at !== undefined && wake.at < Date.now() + IDLE_MS))
      closeWhenIdle(storageKey, entry);
    else void close(storageKey, entry);
  }, IDLE_MS);
  entry.idle.unref();
};

const start = (agent: Agent, scope: AgentScope, storageKey: string) => {
  const started = openHarness(agent, scope, false).then(({ harness, shouldReopen }) => {
    const entry: Running = {
      orgId: scope.orgId,
      harness,
      holds: 0,
      watchers: 0,
      ...(shouldReopen ? { shouldReopen } : {}),
    };

    // A storage error or a lost lease ends the Harness; the next use opens it again.
    void harness.closed.finally(() => {
      entry.closing ??= Promise.resolve();
      clearTimeout(entry.idle);

      if (running().get(storageKey) === started) running().delete(storageKey);
    });

    return entry;
  });

  running().set(storageKey, started);
  started.catch(() => {
    if (running().get(storageKey) === started) running().delete(storageKey);
  });

  return started;
};

const inUse = (storageKey: string, entry: Running) =>
  entry.holds > 0 || Boolean(wakeOf(storageKey, entry)?.active);

const current = async (agent: Agent, scope: AgentScope, storageKey: string): Promise<Running> => {
  const entry = await (running().get(storageKey) ?? start(agent, scope, storageKey));

  if (entry.closing) {
    await entry.closing;

    return current(agent, scope, storageKey);
  }

  if (inUse(storageKey, entry)) return entry;

  const reopen = !entry.stale && !entry.closing && Boolean(await entry.shouldReopen?.());

  if (entry.closing) {
    await close(storageKey, entry);

    return current(agent, scope, storageKey);
  }

  if (!entry.stale && !reopen) return entry;

  entry.stale = true;

  if (inUse(storageKey, entry)) return entry;

  await close(storageKey, entry);

  return current(agent, scope, storageKey);
};

const settle = (storageKey: string, entry: Running) => {
  if (entry.closing || entry.holds > 0) return;

  const wake = wakeOf(storageKey, entry);

  if (!wake) return;

  if (entry.stale && !wake.active) void close(storageKey, entry);
  else if (entry.watchers === 0) closeWhenIdle(storageKey, entry);
};

const hold = (storageKey: string, entry: Running, kind: 'holds' | 'watchers') => {
  entry[kind] += 1;
  clearTimeout(entry.idle);

  return {
    harness: entry.harness,
    release: () => {
      entry[kind] -= 1;
      settle(storageKey, entry);
    },
  };
};

/** The conversation's Harness on this server, held until `release()`; rejects with `StorageBusy`. */
const acquire = async (agent: Agent, scope: AgentScope, kind: 'holds' | 'watchers') => {
  const storageKey = storageKeyOf(agent, scope.key);
  const entry = await current(agent, scope, storageKey);

  if (entry.closing) {
    await entry.closing;

    return acquire(agent, scope, kind);
  }

  return hold(storageKey, entry, kind);
};

export const holdHere = async (agent: Agent, scope: AgentScope) => {
  const storageKey = storageKeyOf(agent, scope.key);

  const entry = await running()
    .get(storageKey)
    ?.catch(() => null);

  return entry && !entry.closing ? hold(storageKey, entry, 'holds') : null;
};

/**
 * Holds the Harness for a client following the conversation: it stays open, but a reopen still
 * closes it, which ends the watch.
 */
export const watchHold = (agent: Agent, scope: AgentScope) => acquire(agent, scope, 'watchers');

/**
 * Runs `fn` with the conversation's Harness on this server, opening it when no server runs it.
 * Rejects with `StorageBusy` while another server does. The Harness stays open while `fn` runs,
 * and closes once nothing uses or runs it for a minute.
 */
export const withHarness = async <T>(
  agent: Agent,
  scope: AgentScope,
  fn: (harness: Harness) => Promise<T>,
) => {
  const held = await acquire(agent, scope, 'holds');

  try {
    return await fn(held.harness);
  } finally {
    held.release();
  }
};

/**
 * Whether an agent works in the conversation here. One that is only open closes, so the server that
 * asks can open it.
 */
export const isAtWork = async (storageKey: string) => {
  const entry = await running()
    .get(storageKey)
    ?.catch(() => null);

  if (!entry) return false;

  if (inUse(storageKey, entry)) return true;

  await close(storageKey, entry);

  return false;
};

const stopHere = async (storageKey: string) => {
  const started = running().get(storageKey);

  if (!started) return;

  const { harness } = await started;
  const conversation = await harness.conversation(ROOT_CONVERSATION_ID, BACKGROUND_CONTEXT);

  await conversation?.abort(BACKGROUND_CONTEXT);
};

/**
 * Stops the root conversation's run, here or on the server that runs it. What the run wrote stays.
 * Call it outside a transaction: the run writes on connections of its own.
 */
export const stopAgent = async (agent: NamedAgent, scope: AgentScope) => {
  const storageKey = storageKeyOf(agent, scope.key);

  if (running().has(storageKey)) {
    await stopHere(storageKey);

    return;
  }

  const signal = JSON.stringify({ o: scope.orgId, k: 'agent-stop', s: storageKey });

  await withOrg(scope.orgId, (tx) => tx.execute(sql`select pg_notify('core_live', ${signal})`));
};

const evictHere = (prefixes: readonly string[]) =>
  Promise.all(
    [...running().entries()]
      .filter(([storageKey]) => prefixes.some((prefix) => storageKey.startsWith(prefix)))
      .map(async ([storageKey, started]) => {
        const entry = await started.catch(() => null);

        if (!entry || entry.closing) return;

        entry.stale = true;

        if (!inUse(storageKey, entry)) await close(storageKey, entry);
      }),
  );

const evictLogged = (prefixes: readonly string[]) =>
  evictHere(prefixes).catch((error: unknown) => {
    log.warn({ err: error, prefixes }, 'agents: could not close conversations');
  });

const EVICT_CHUNK = 100;

/** Closes the conversations here and, once `client`'s transaction commits, on every server. */
export const evictConversations = async (client: Db, orgId: string, prefixes: string[]) => {
  // Not awaited: closing one writes on a connection of its own while `client` holds another.
  void evictLogged(prefixes);

  await inOrder(partsOf(prefixes, EVICT_CHUNK), (chunk) => {
    const signal = JSON.stringify({ o: orgId, k: 'agent-evict', s: chunk });

    return client.execute(sql`select pg_notify('core_live', ${signal})`);
  });
};

/**
 * Closes the conversations of an organisation that is closed, at work or not: a model stops writing.
 * Their tasks resume once it is open (`recovery.ts`, and the jobs that wait for an answer).
 */
const closeIfClosed = async (orgId: string, entries: [string, Running][]) => {
  const closed = await withOrg(orgId, requireOpen).then(
    () => false,
    (error: unknown) => {
      if (error instanceof WorkspaceClosed) return true;

      throw error;
    },
  );

  if (closed) await Promise.all(entries.map(([key, entry]) => close(key, entry)));
};

/** Stops what this server runs for closed organisations: `orgId`, or any without it. */
const stopClosed = async (orgId?: string) => {
  const started = await Promise.all(
    [...running().entries()].map(async ([key, entry]) => ({
      key,
      entry: await entry.catch(() => null),
    })),
  );

  const byOrg = new Map<string, [string, Running][]>();

  for (const { key, entry } of started)
    if (entry && (!orgId || entry.orgId === orgId))
      byOrg.set(entry.orgId, [...(byOrg.get(entry.orgId) ?? []), [key, entry]]);

  await inOrder([...byOrg], ([org, entries]) => closeIfClosed(org, entries));
};

const stopClosedLogged = (orgId?: string) => {
  stopClosed(orgId).catch((error: unknown) => {
    log.error({ err: error, orgId }, 'agents: could not stop those of a closed organisation');
  });
};

const followSignals = () => {
  serverHub().on('resync', () => {
    void evictLogged(['']);
    stopClosedLogged();
  });
  serverHub().on('moved', () => void evictLogged(['']));

  serverHub().on('signal', (signal: LiveSignal) => {
    if (signal.k === 'standing') {
      stopClosedLogged(signal.o);

      return;
    }

    if (signal.k === 'agent-evict') {
      void evictLogged(signal.s);

      return;
    }

    if (signal.k !== 'agent-stop') return;

    stopHere(signal.s).catch((error: unknown) => {
      log.warn({ err: error, storageKey: signal.s }, 'agents: could not stop a conversation');
    });
  });
};

const STORAGE_TABLES = [
  schema.agentDurableMetadata,
  schema.agentRecordIds,
  schema.agentConversations,
  schema.agentEntries,
  schema.agentTasks,
  schema.agentSubmissions,
  schema.agentDocuments,
  schema.agentDocumentRevisions,
];

/**
 * Closes the conversation on this server, then deletes everything its storage holds, discards its
 * workspace files and runs `also`, in one transaction. A server that still runs it loses its lease at
 * its next commit. Call it outside a transaction: closing writes on a connection of its own.
 */
export const removeAgent = async (
  agent: Agent,
  scope: AgentScope,
  also?: (tx: Db) => Promise<unknown>,
) => {
  const storageKey = storageKeyOf(agent, scope.key);

  const entry = await running()
    .get(storageKey)
    ?.catch(() => null);

  if (entry) await close(storageKey, entry);

  // After the writer is closed, so a file it was saving is in the manifest by now.
  await withOrg(scope.orgId, async (tx) => {
    await discardWorkspaceFiles(tx, storageKey);
    await Promise.all(
      STORAGE_TABLES.map((table) => tx.delete(table).where(eq(table.storageKey, storageKey))),
    );
    await also?.(tx);
  });
};

/** Closes every conversation this server runs, at shutdown; their tasks resume elsewhere. */
export const closeAgents = () =>
  Promise.all(
    [...running().entries()].map(async ([storageKey, started]) =>
      close(storageKey, await started).catch(() => undefined),
    ),
  );
