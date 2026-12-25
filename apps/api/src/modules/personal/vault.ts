import type { coreContract } from '@erxes/core-contract';
import type { InferContractRouterInputs } from '@orpc/contract';
import { BuiltinAssistantProvider } from '@erxes/core-contract';
import {
  accounts,
  newId,
  personalConnections as connections,
  personalNotes,
  withAccount,
} from '@erxes/core-db';
import { MODEL_PROVIDERS } from '@erxes/integrations/server';
import { and, eq, sql } from 'drizzle-orm';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { sealPersonal, openPersonal } from '../secrets/vault';
import {
  defaultModelOf,
  keyedProviders,
  providerLabel,
  providerModels,
} from '../assistant/providers';
import { serverClient } from '../integrations/oauth';
import { github } from '../integrations/apps/github';
import { inspect } from '../mcpClient/mcpServers.service';

const providers = () => [
  ...keyedProviders().map((key) => ({
    key,
    name: providerLabel(key),
    model: defaultModelOf(key) ?? null,
    models: providerModels(key),
    dashboard: MODEL_PROVIDERS[key].dashboard ?? null,
  })),
  ...(serverClient('googlesheets')
    ? [{ key: 'googlesheets', name: 'Google Sheets', model: null, models: [], dashboard: null }]
    : []),
  {
    key: 'github',
    name: 'GitHub',
    model: null,
    models: [],
    dashboard: 'https://github.com/settings/personal-access-tokens',
  },
  { key: 'mcp', name: 'MCP server', model: null, models: [], dashboard: null },
];

export const bound = (accountId: string, key: string, id: string) =>
  JSON.stringify([accountId, key, id]);

export const vault = (accountId: string) =>
  withAccount(accountId, async (tx) => ({
    providers: providers(),
    connections: await tx
      .select({
        id: connections.id,
        key: connections.key,
        name: connections.name,
        updatedAt: connections.updatedAt,
      })
      .from(connections)
      .orderBy(connections.name),
  }));

const modelClient = (key: string, apiKey: string) => {
  const provider = BuiltinAssistantProvider.parse(key);

  if (!keyedProviders().includes(provider)) throw fail('NOT_ALLOWED', 'Provider unavailable');
  const integration = MODEL_PROVIDERS[provider];
  const baseUrl = config.assistant.endpoints[provider];
  const client = integration.client({ apiKey }, baseUrl ? { baseUrl } : {});

  return { provider, integration, client };
};

const verify = async (key: string, secret: string, url?: string) => {
  if (key === 'mcp' && url) {
    await inspect({ url, headers: secret ? { Authorization: 'Bearer ' + secret } : {} });

    return;
  }

  if (!secret) throw fail('NOT_CONNECTED', 'Enter the required credentials');

  if (key === 'github') {
    await github.verify?.({ accessToken: secret });

    return;
  }

  const { integration, client } = modelClient(key, secret);
  await integration.verify?.(client);
};

export const connect = async (
  accountId: string,
  { key, secret, url }: InferContractRouterInputs<typeof coreContract>['personal']['connect'],
) => {
  const spec = providers().find((item) => item.key === key);

  if (!spec || key === 'googlesheets') throw fail('NOT_FOUND', 'Provider unavailable');

  try {
    await verify(key, secret, url);
  } catch {
    throw fail(
      'NOT_CONNECTED',
      'Could not verify this connection. Check your credentials and try again.',
    );
  }

  const id = newId();
  const name = key === 'mcp' && url ? new URL(url).host : spec.name;

  const sealed = sealPersonal(
    key === 'mcp' ? JSON.stringify({ secret, url }) : secret,
    bound(accountId, key, id),
  );

  await withAccount(accountId, async (tx) => {
    await tx
      .insert(connections)
      .values({ id, key, name, sealed })
      .onConflictDoUpdate({
        target: [connections.accountId, connections.key, connections.name],
        set: { id, sealed, updatedAt: sql`now()` },
      });

    if (spec.model)
      await tx
        .update(accounts)
        .set({ assistantProvider: key, assistantModel: spec.model })
        .where(eq(accounts.id, accountId));
  });
};

export const disconnect = (accountId: string, id: string) =>
  withAccount(accountId, async (tx) => {
    const [row] = await tx
      .delete(connections)
      .where(eq(connections.id, id))
      .returning({ key: connections.key });

    if (!row) throw fail('NOT_FOUND', 'Connection unavailable');
    await tx
      .update(accounts)
      .set({ assistantProvider: null, assistantModel: null })
      .where(and(eq(accounts.id, accountId), eq(accounts.assistantProvider, row.key)));
  });

/** The model the person chose at their own provider; null when they chose none. */
export const ownModel = (accountId: string) =>
  withAccount(accountId, async (tx) => {
    const [profile] = await tx.select().from(accounts).limit(1);

    if (!profile?.assistantProvider || !profile.assistantModel) return null;

    const [row] = await tx
      .select()
      .from(connections)
      .where(eq(connections.key, profile.assistantProvider))
      .limit(1);

    if (!row) throw fail('NOT_CONNECTED', 'Connect a personal AI provider first');

    const { provider, client } = modelClient(
      row.key,
      openPersonal(row.sealed, bound(accountId, row.key, row.id)),
    );

    return { id: row.id, key: { ...client, provider }, model: profile.assistantModel };
  });

/** What the person asked their assistant to remember. */
export const personalNotesOf = (accountId: string) =>
  withAccount(accountId, (tx) =>
    tx
      .select({
        name: personalNotes.name,
        kind: personalNotes.kind,
        content: personalNotes.content,
      })
      .from(personalNotes)
      .limit(40),
  );
