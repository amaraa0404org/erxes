import { newId, personalConnections as connections, withAccount } from '@erxes/core-db';
import { oauthKeys } from '@erxes/plugin-sdk/integrations';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { config } from '~/config';
import { fail } from '~/http/errors';
import { coreKey } from '~/lib/coreKey';
import { hmacSha256, randomToken, safeEqual, sha256 } from '~/lib/crypto';
import { githubSend } from '../integrations/apps/githubHooks';
import { SHEETS_RECORDS } from '../integrations/apps/googleSheetsApi';
import { keysFrom, requestTokens, serverClient, withSignIn } from '../integrations/oauth';
import { keyedOf } from '../integrations/registry';
import { inspect } from '../mcpClient/mcpServers.service';
import { openPersonal, sealPersonal } from '../secrets/vault';
import { bound } from './vault';

const sheets = 'googlesheets';

const setup = () => {
  const app = serverClient(sheets);

  if (!app) throw fail('NOT_SET_UP', 'Google Sheets requires a server OAuth app');
  const integration = withSignIn(keyedOf(sheets));

  return { app, integration, redirect: new URL('/profile/integrations', config.app.url).href };
};

const proof = (purpose: string, id: string, value: string) =>
  hmacSha256(coreKey('personal-google-' + purpose), JSON.stringify([id, value]), 'base64url');

export const authorize = (accountId: string) => {
  const { app, integration, redirect } = setup();
  const nonce = randomToken(24) + '.' + String(Date.now() + 600000);
  const state = nonce + '.' + proof('state', accountId, nonce);
  const url = new URL(integration.oauth.authorizeUrl);
  url.search = new URLSearchParams({
    client_id: app.clientId,
    redirect_uri: redirect,
    response_type: 'code',
    state,
    access_type: 'offline',
    prompt: 'consent',
    scope: 'openid email https://www.googleapis.com/auth/drive.metadata.readonly',
    code_challenge: sha256(proof('pkce', accountId, state), 'base64url'),
    code_challenge_method: 'S256',
  }).toString();

  return { url: url.href };
};

export const complete = async (
  accountId: string,
  { state, code }: { state: string; code: string },
) => {
  const [nonce, expires, signature, ...extra] = state.split('.');

  if (
    !nonce ||
    !expires ||
    !signature ||
    extra.length ||
    !(Number(expires) > Date.now()) ||
    !safeEqual(signature, proof('state', accountId, nonce + '.' + expires))
  )
    throw fail('INVALID_LINK', 'Start the connection again in Profile');
  const { app, integration, redirect } = setup();

  const tokens = await requestTokens(integration, {
    grant_type: 'authorization_code',
    code,
    code_verifier: proof('pkce', accountId, state),
    redirect_uri: redirect,
    client_id: app.clientId,
    client_secret: app.clientSecret,
  });

  const keys = keysFrom(tokens);
  const account = await integration.oauth.account(keys.accessToken);
  const id = newId();

  const sealed = sealPersonal(
    JSON.stringify({ ...keys, accountId: account.id, account: account.name }),
    bound(accountId, sheets, id),
  );

  await withAccount(accountId, (tx) =>
    tx
      .insert(connections)
      .values({ id, key: sheets, name: account.name, sealed })
      .onConflictDoUpdate({
        target: [connections.accountId, connections.key, connections.name],
        set: { id, sealed, updatedAt: sql`now()` },
      }),
  );
};

const renewed = async (row: typeof connections.$inferSelect, secret: string) => {
  const keys = oauthKeys.parse(JSON.parse(secret));

  if (!keys.expiresAt || keys.expiresAt > Date.now() / 1000 + 60) return keys;

  if (!keys.refreshToken) throw fail('NOT_CONNECTED', 'Reconnect Google Sheets');
  const { app, integration } = setup();

  const next = keysFrom(
    await requestTokens(integration, {
      grant_type: 'refresh_token',
      client_id: app.clientId,
      client_secret: app.clientSecret,
      refresh_token: keys.refreshToken,
    }),
    keys,
  );

  const sealed = sealPersonal(JSON.stringify(next), bound(row.accountId, row.key, row.id));

  const [changed] = await withAccount(row.accountId, (tx) =>
    tx
      .update(connections)
      .set({ sealed, updatedAt: sql`now()` })
      .where(and(eq(connections.id, row.id), eq(connections.sealed, row.sealed)))
      .returning({ id: connections.id }),
  );

  if (!changed) throw fail('NOT_CONNECTED', 'Connection changed. Try again.');

  return next;
};

const repositories = z.array(z.object({ full_name: z.string() }));
const endpoint = z.object({ url: z.string(), secret: z.string() });

const names = async (row: typeof connections.$inferSelect) => {
  const secret = openPersonal(row.sealed, bound(row.accountId, row.key, row.id));

  if (row.key === 'github') {
    const response = await githubSend(
      { accessToken: secret },
      'GET',
      '/user/repos?per_page=100&sort=updated',
    );

    return repositories.parse(JSON.parse(response)).map((repo) => repo.full_name);
  }

  if (row.key === 'mcp') {
    const saved = endpoint.parse(JSON.parse(secret));

    const result = await inspect({
      url: saved.url,
      headers: saved.secret ? { Authorization: 'Bearer ' + saved.secret } : {},
    });

    return result.tools.map((tool) => tool.name);
  }

  if (row.key === sheets && SHEETS_RECORDS.spreadsheet) {
    const client = await renewed(row, secret);
    const entries = await SHEETS_RECORDS.spreadsheet.list({ client, parents: [], search: '' });

    return entries.map((item) => item.label);
  }

  throw fail('NOT_CONNECTED', 'This connection has no resource list');
};

export const inspectConnection = async (accountId: string, id: string) => {
  const [row] = await withAccount(accountId, (tx) =>
    tx.select().from(connections).where(eq(connections.id, id)),
  );

  if (!row) throw fail('NOT_FOUND', 'Connection unavailable');

  try {
    return await names(row);
  } catch {
    throw fail('NOT_CONNECTED', 'Cannot read the connection. Check its permissions or reconnect.');
  }
};
