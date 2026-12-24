import type { coreContract } from '@erxes/core-contract';
import {
  enterScope,
  newId,
  personalThreads as threads,
  users,
  withAccount,
  withOrg,
} from '@erxes/core-db';
import type { InferContractRouterInputs } from '@orpc/contract';
import { and, desc, eq, sql } from 'drizzle-orm';
import { can } from '~/http/access';
import { fail } from '~/http/errors';
import { memberOf } from '~/http/members';
import { searchRecords } from '../search/search.service';
import { answerFor } from './answer';
import { accessible } from './membership';
import type { Person } from './session';

type Input = InferContractRouterInputs<typeof coreContract>['personal']['send'];

type Thread = typeof threads.$inferSelect;

type Source = Thread['sources'][number];

const denied = () =>
  fail('NOT_ALLOWED', 'This conversation requires access to all its original workspaces');

const changed = () =>
  fail('TAKEN', 'This chat changed. Reopen it before sending again.', { field: 'revision' });

const permissions = async (person: Person) => {
  const spaces = await accessible(person);

  const entries = await Promise.all(
    spaces.map(async (space) => {
      const [user] = await withOrg(space.orgId, (tx) =>
        tx
          .select({ version: users.sessionVersion })
          .from(users)
          .where(eq(users.id, space.userId))
          .limit(1),
      );

      const member = user && (await memberOf(space.orgId, space.userId, user.version));

      if (!member || member.support || !can(member, 'assistant.chat')) return null;

      const source = {
        orgId: space.orgId,
        userId: space.userId,
        version: user.version,
        permissions: [member.role, ...member.permissions.toSorted()],
      };

      return { source, member, name: space.name };
    }),
  );

  return new Map(entries.flatMap((entry) => (entry ? [[entry.source.orgId, entry] as const] : [])));
};

type Access = Awaited<ReturnType<typeof permissions>>;

const allowed = (sources: Source[], access: Access) =>
  sources.every((s) => {
    const now = access.get(s.orgId)?.source;

    return (
      now &&
      now.userId === s.userId &&
      now.version === s.version &&
      JSON.stringify(now.permissions) === JSON.stringify(s.permissions)
    );
  });

const describe = (thread: Pick<Thread, 'id' | 'title' | 'sources' | 'revision' | 'updatedAt'>) => ({
  id: thread.id,
  title: thread.title,
  revision: thread.revision,
  updatedAt: thread.updatedAt,
  organizations: thread.sources.map((s) => s.orgId),
});

export const listThreads = async (person: Person) => {
  const access = await permissions(person);

  const rows = await withAccount(person.accountId, (tx) =>
    tx
      .select({
        id: threads.id,
        title: threads.title,
        sources: threads.sources,
        revision: threads.revision,
        updatedAt: threads.updatedAt,
      })
      .from(threads)
      .orderBy(desc(threads.updatedAt))
      .limit(100),
  );

  return rows.filter((row) => allowed(row.sources, access)).map(describe);
};

const load = async (person: Person, id: string, access: Access) => {
  const [row] = await withAccount(person.accountId, (tx) =>
    tx.select().from(threads).where(eq(threads.id, id)),
  );

  if (!row) throw fail('NOT_FOUND', 'Conversation unavailable');

  if (!allowed(row.sources, access)) throw denied();

  return row;
};

export const history = async (person: Person, id: string) => {
  const row = await load(person, id, await permissions(person));

  return { ...describe(row), messages: row.messages };
};

const contextFor = async (access: Access, sources: Source[], input: Input) => {
  const ids = new Set([...sources.map((s) => s.orgId), ...(input.organizationIds ?? [])]);

  if (ids.size > 10) throw denied();

  const data = await Promise.all(
    [...ids].map(async (orgId) => {
      const space = access.get(orgId);

      if (!space) throw denied();
      const { member, name, source } = space;
      const q = input.lookup;

      const matches =
        q && input.organizationIds?.includes(orgId)
          ? await enterScope(member, orgId, () =>
              withOrg(orgId, (tx) => searchRecords(tx, { q, limit: 4 })),
            )
          : undefined;

      return { source, records: { workspace: name, matches: matches?.data } };
    }),
  );

  return { sources: data.map((d) => d.source), records: data.map((d) => d.records) };
};

/** The workspace the person is in, if its assistant is theirs to use. */
const payingWorkspace = (access: Access, orgId: string | undefined) =>
  (orgId && access.get(orgId)?.source) || null;

export const send = async (person: Person, input: Input) => {
  const access = await permissions(person);
  const old = input.threadId ? await load(person, input.threadId, access) : null;

  if (old && input.revision !== old.revision) throw changed();
  const { sources, records } = await contextFor(access, old?.sources ?? [], input);

  const messages: Thread['messages'] = [
    ...(old?.messages ?? []),
    { role: 'user', text: input.message },
  ];

  if (messages.length > 100) throw fail('NOT_ALLOWED', 'Start a new chat to continue');
  const id = old?.id ?? newId();

  const text = await answerFor({
    accountId: person.accountId,
    threadId: id,
    messages,
    records,
    workspace: payingWorkspace(access, input.workspaceId),
  });

  if (!allowed(sources, await permissions(person))) throw denied();
  messages.push({ role: 'assistant', text });

  const [row] = await withAccount(person.accountId, (tx) =>
    old
      ? tx
          .update(threads)
          .set({ messages, sources, updatedAt: sql`now()`, revision: old.revision + 1 })
          .where(and(eq(threads.id, old.id), eq(threads.revision, old.revision)))
          .returning()
      : tx
          .insert(threads)
          .values({ id, title: input.message.slice(0, 90), sources, messages })
          .returning(),
  );

  if (!row) throw changed();

  return { ...describe(row), messages };
};
