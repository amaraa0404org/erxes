import { afterEach, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '~/config';
import { randomToken, sha256 } from '~/lib/crypto';
import { useTestDatabase } from './db';
import { ACME, GLOBEX, TODAY, useMovedWorkspaces } from './moving.fixture';
import { CONTACTS } from './orgApps.fixture';
import { PAT_GLOBEX } from './workspaces.fixture';

const REDIRECT = 'https://assistant.example/return';

const MCP = `${ACME}/core/v1/mcp`;

const CALLBACK = '/core/v1/integrations/oauth/callback';

const Tokens = z.object({ access_token: z.string(), refresh_token: z.string() });

const queryOf = (address: string) => new URL(address, TODAY).searchParams;

/** The page an app opens for a person to allow it, at the address the app knows. */
const authorizeAt = (at: string, app: string, verifier: string) =>
  `${at}/core/v1/oauth/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: app,
    redirect_uri: REDIRECT,
    state: 's-1',
    code_challenge: sha256(verifier, 'base64url'),
    code_challenge_method: 'S256',
    resource: MCP,
  }).toString()}`;

/** Apps and services that know a workspace by the address it had. */
describe('OAuth over a workspace’s old address', () => {
  useTestDatabase();

  const t = useMovedWorkspaces();

  type Browser = Awaited<ReturnType<typeof t.patAtAcme>>;

  const form = (at: string, body: Record<string, string>) =>
    t.browser().ask(`${at}/core/v1/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
    });

  const register = async () => {
    const answer = await t.browser().call(`${ACME}/core/v1/oauth/register`, {
      client_name: 'Assistant',
      redirect_uris: [REDIRECT],
    });

    return z.object({ client_id: z.string() }).parse(await answer.json()).client_id;
  };

  /** Allows the app on the page at today's address: what the app gets back. */
  const allow = async (person: Browser, page: string) => {
    const asked = await person.visit(new URL(page, TODAY).href);
    const request = queryOf(asked.headers.get('location') ?? '').get('request') ?? '';

    const decided = await person.call(
      `${TODAY}/core/v1/oauth-consent`,
      { request, allow: true },
      { 'x-erxes-org': t.ids.acme },
    );

    return queryOf(z.object({ redirectTo: z.string() }).parse(await decided.json()).redirectTo);
  };

  afterEach(() => {
    config.integrations.oauthCallbackUrl = undefined;
  });

  it('connects an app that knows the old one, and goes on answering it there', async () => {
    const app = await register();
    const verifier = randomToken(32);
    const pat = await t.patAtAcme();
    const { to } = await pat.open(authorizeAt(ACME, app, verifier));
    const answer = await allow(pat, to);

    expect(answer.get('iss')).toBe(`${ACME}/core/v1`);

    const first = await form(ACME, {
      grant_type: 'authorization_code',
      client_id: app,
      code: answer.get('code') ?? '',
      redirect_uri: REDIRECT,
      code_verifier: verifier,
      resource: MCP,
    });

    const { refresh_token } = Tokens.parse(await first.json());

    const renewed = await form(ACME, {
      grant_type: 'refresh_token',
      client_id: app,
      refresh_token,
    });

    const { access_token } = Tokens.parse(await renewed.json());

    const tools = await t.browser().call(
      MCP,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      {
        authorization: `Bearer ${access_token}`,
        accept: 'application/json, text/event-stream',
        'sec-fetch-site': '',
      },
    );

    expect(tools.status).toBe(200);
  });

  it('never says it is an address that is not the workspace’s own', async () => {
    const app = await register();
    const pat = await t.patAtAcme();
    const { to } = await pat.open(authorizeAt(ACME, app, randomToken(32)));

    const issuerFor = async (at: string) => {
      const page = new URL(to, TODAY);

      page.searchParams.set('erxesAt', at);

      const asked = await pat.visit(page.href);
      const location = queryOf(asked.headers.get('location') ?? '');

      return location.get('error') ?? 'allowed';
    };

    expect(await issuerFor(ACME)).toBe('allowed');
    // The app asks for tokens for Acme's address: from any other one it gets none.
    expect(await issuerFor(GLOBEX)).toBe('invalid_target');
    expect(await issuerFor('https://evil.example')).toBe('invalid_target');
    expect(await issuerFor('http://acme.old.example')).toBe('invalid_target');
  });

  it('asks a member of another workspace alone to sign in to the one whose app it is', async () => {
    const pat = await t.patAtAcme();

    await pat.open(`${ACME}/`);

    const made = await pat.call(
      `${TODAY}/core/v1/api-keys`,
      { ...CONTACTS, name: 'Zapier', type: 'oauth' },
      { 'x-erxes-org': t.ids.acme },
    );

    const app = z.object({ apiKey: z.object({ id: z.string() }) }).parse(await made.json()).apiKey;
    const stranger = await t.inAt(GLOBEX, PAT_GLOBEX);

    await stranger.open(`${GLOBEX}/`);

    const asked = await stranger.visit(authorizeAt(TODAY, app.id, randomToken(32)));
    const signIn = new URL(asked.headers.get('location') ?? '', TODAY);

    expect(signIn.pathname).toBe('/sign-in');
    expect(queryOf(signIn.searchParams.get('next') ?? '').get('erxesOrg')).toBe(t.ids.acme);
  });

  it('finishes a service’s sign-in that comes back to the old one where the session is', async () => {
    const pat = await t.patAtAcme();

    await pat.open(`${ACME}/`);

    const as = { 'x-erxes-org': t.ids.acme };

    await pat.ask(`${TODAY}/core/v1/integrations/googlesheets/oauth-app`, {
      method: 'PUT',
      headers: { ...as, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      body: JSON.stringify({ clientId: 'acme.apps.example', clientSecret: 'secret' }),
    });

    config.integrations.oauthCallbackUrl = `https://{subdomain}.old.example${CALLBACK}`;

    const started = await pat.call(`${TODAY}/core/v1/integrations/googlesheets/authorize`, {}, as);

    const url = queryOf(z.object({ url: z.string() }).parse(await started.json()).url);

    expect(url.get('redirect_uri')).toBe(`${ACME}${CALLBACK}`);

    const back = await pat.visit(
      `${ACME}${CALLBACK}?error=access_denied&state=${url.get('state') ?? ''}`,
    );

    const finish = back.headers.get('location') ?? '';

    expect(finish).toContain(`${TODAY}/core/v1/integrations/oauth/finish?error=access_denied`);
    expect((await pat.visit(finish)).headers.get('location')).toBe(
      `${TODAY}/o/${t.ids.acme}/settings/integrations/googlesheets?error=access_denied`,
    );
    // Nobody else's browser finishes it.
    expect((await t.browser().visit(finish)).status).toBe(403);
  });
});
