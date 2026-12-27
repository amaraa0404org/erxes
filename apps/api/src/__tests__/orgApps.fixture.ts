import { z } from 'zod';
import { randomToken, sha256 } from '~/lib/crypto';
import { READ_CONTACTS } from './apiKeySupport';
import type { useTwoOrgs } from './support';

export const REDIRECT = 'https://zapier.example.com/oauth/return';

export const Tokens = z.object({ access_token: z.string(), refresh_token: z.string() });

export const CONTACTS = { ...READ_CONTACTS, lifetimeDays: null };

interface App {
  id: string;
  /** An app of the organisation has one; one that registered itself proves itself with PKCE alone. */
  secret?: string;
  /** What its tokens are for: the MCP server, for an app that registered itself. */
  resource?: string;
}

/** Apps members connect to the first organisation, over HTTP as an app does it. */
export const orgApps = (two: ReturnType<typeof useTwoOrgs>) => {
  const makeApp = async (access: 'read' | 'write' = 'write') => {
    const made = await two.owner().apiKeys.create({
      ...CONTACTS,
      name: 'Zapier',
      type: 'oauth',
      areas: { contacts: access },
    });

    return { id: made.apiKey.id, secret: made.key };
  };

  /** An app that registers itself to act through the MCP server. */
  const registerApp = async () => {
    const answer = await fetch(two.url('/core/v1/oauth/register'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT] }),
    });

    const { client_id: id } = z.object({ client_id: z.string() }).parse(await answer.json());

    return { id, resource: two.url('/core/v1/mcp') };
  };

  const authorize = async (
    app: Pick<App, 'id' | 'resource'>,
    user: string,
    org: string,
    challenge: string,
    { redirect = REDIRECT, accept = '*/*' } = {},
  ) => {
    const url = new URL(two.url('/core/v1/oauth/authorize'));

    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: app.id,
      redirect_uri: redirect,
      state: 's-1',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      ...(app.resource && { resource: app.resource }),
    }).toString();

    return fetch(url, {
      redirect: 'manual',
      headers: { accept, cookie: `erxes_session=${await two.token(user, org)}` },
    });
  };

  const token = (body: Record<string, string>, headers: Record<string, string> = {}) =>
    fetch(two.url('/core/v1/oauth/token'), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body: new URLSearchParams(body),
    });

  /** What an app sends for its tokens once the member allowed it. */
  const allow = async (app: App, user: string) => {
    const verifier = randomToken(32);
    const asked = await authorize(app, user, two.ids.org, sha256(verifier, 'base64url'));
    const page = new URL(asked.headers.get('location') ?? '', two.url('/'));
    const request = page.searchParams.get('request') ?? '';
    const member = two.client({ user, org: two.ids.org });
    const consent = await member.oauthConsent.get({ request });
    const { redirectTo } = await member.oauthConsent.decide({ request, allow: true });

    const form = {
      grant_type: 'authorization_code',
      client_id: app.id,
      code: new URL(redirectTo).searchParams.get('code') ?? '',
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      ...(app.resource && { resource: app.resource }),
    };

    return { page, consent, form };
  };

  const connect = async (app: App, user: string) => {
    const { form, ...allowed } = await allow(app, user);
    const answer = await token({ ...form, ...(app.secret && { client_secret: app.secret }) });

    return { ...allowed, form, tokens: Tokens.parse(await answer.json()) };
  };

  /** The answer to a new token for a connected app's refresh token. */
  const renew = (app: App, refreshToken: string) =>
    token({
      grant_type: 'refresh_token',
      client_id: app.id,
      refresh_token: refreshToken,
      ...(app.secret && { client_secret: app.secret }),
      ...(app.resource && { resource: app.resource }),
    });

  return { makeApp, registerApp, authorize, token, allow, connect, renew };
};
