import { CORE_API_PREFIX, coreContract } from '@erxes/core-contract';
import { createORPCClient } from '@orpc/client';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { type ChildProcess, fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, beforeAll } from 'vite-plus/test';
import { z } from 'zod';
import { SIGN_IN_START } from '@erxes/core-contract/workspacePaths';
import { config } from '~/config';
import { randomToken, sha256 } from '~/lib/crypto';
import { testDatabaseUrl } from './db';
import { TEST_SIGN_IN_ROLE } from './globalSetup';
import type { CoreClient, useTestServer } from './support';

/** A site besides erxes that signs its people in here, as `SIGN_IN_APPS` names it. */
export const SITE = 'test-site';
export const SITE_CALLBACK = 'https://site.example/auth/done';

export const NARA = { email: 'nara@example.test', name: 'Nara Bat' };

/** Where a visit stopped. */
export const lastOf = (way: string[]) => way.at(-1) ?? '';

/** The code a site got back. */
export const codeIn = (way: string[]) => new URL(lastOf(way)).searchParams.get('code') ?? '';

const freePort = async () => {
  const probe = createServer().listen(0, '127.0.0.1');

  await once(probe, 'listening');

  const address = probe.address();

  probe.close();

  if (address === null || typeof address === 'string') throw new Error('no free port');

  return address.port;
};

const Emails = z.array(z.object({ to: z.string(), subject: z.string() }));

/** A person's browser: a cookie jar for each address, which redirects are followed with. */
const browserWith = () => {
  const jars = new Map<string, Map<string, string>>();

  const jarOf = (url: string) => {
    const { origin } = new URL(url);
    const jar = jars.get(origin) ?? new Map<string, string>();

    jars.set(origin, jar);

    return jar;
  };

  const cookies = (url: string) =>
    [...jarOf(url)].map(([name, value]) => `${name}=${value}`).join('; ');

  const keepCookies = (url: string, response: Response) => {
    for (const set of response.headers.getSetCookie()) {
      const [pair = ''] = set.split(';');
      const at = pair.indexOf('=');
      const gone = /max-age=0|expires=thu, 01 jan 1970/i.test(set);

      if (gone) jarOf(url).delete(pair.slice(0, at));
      else jarOf(url).set(pair.slice(0, at), pair.slice(at + 1));
    }
  };

  /** Opens an address without following where it leads. */
  const open = async (url: string) => {
    const response = await fetch(url, { redirect: 'manual', headers: { cookie: cookies(url) } });

    keepCookies(url, response);

    const location = response.headers.get('location');

    return { response, to: location === null ? null : new URL(location, url).href };
  };

  /** Follows redirects, and answers every address on the way: the last is where it stops. */
  const visit = async (url: string, seen: string[] = []): Promise<string[]> => {
    if (seen.length > 12) throw new Error(`goes round in circles:\n${seen.join('\n')}`);

    const way = [...seen, url];

    // A site nobody runs here is where the test looks.
    if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) return way;

    const { to } = await open(url);

    return to === null ? way : visit(to, way);
  };

  /** The typed client of the pages at `base`, in this browser. */
  const api = (base: string): CoreClient =>
    createORPCClient(
      new OpenAPILink(coreContract, {
        url: () => `${base}${CORE_API_PREFIX}`,
        headers: () => ({ origin: base, cookie: cookies(base) }),
        fetch: async (request, init) => {
          const response = await fetch(request, init);

          keepCookies(base, response);

          return response;
        },
      }),
    );

  return { open, visit, api, jar: jarOf };
};

/** The sign-in server beside a file's core, which sends its people there. */
export const useSignInServer = (core: ReturnType<typeof useTestServer>) => {
  const state: { base: string; child?: ChildProcess } = { base: '' };
  const before = { appUrl: config.app.url, registration: config.auth.registration };
  const keys = generateKeyPair('ES256', { extractable: true });

  beforeAll(async () => {
    const port = await freePort();
    const { publicKey } = await keys;
    const { kty, crv, x, y } = await exportJWK(publicKey);
    const database = new URL(testDatabaseUrl());

    // By name: passkeys belong to a host, and a bare address is none.
    state.base = `http://localhost:${port}`;
    config.app.url = core.url('');
    config.auth.registration = true;
    config.signInServer.url = state.base;
    database.username = TEST_SIGN_IN_ROLE;
    database.password = 'sign-in-pass';

    const child = fork(resolve(import.meta.dirname, 'signInServer.entry.ts'), {
      execArgv: ['--import', 'tsx'],
      cwd: resolve(import.meta.dirname, '../..'),
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        LOG_LEVEL: 'silent',
        DATA_URL: database.href,
        APP_URL: state.base,
        SIGN_IN_FOR: core.url(''),
        SIGN_IN_APPS: JSON.stringify({
          [SITE]: { callbacks: [SITE_CALLBACK], key: { kty, crv, x, y } },
        }),
        CORE_MULTI_ORG: 'true',
        CORE_ACCOUNT_REGISTRATION: 'true',
        CORE_SIGNING_KEY: process.env.CORE_SIGNING_KEY,
      },
    });

    state.child = child;
    await Promise.race([
      once(child, 'message'),
      once(child, 'exit').then(() => {
        throw new Error('the sign-in server did not start');
      }),
    ]);
  });

  afterAll(() => {
    state.child?.disconnect();
    config.app.url = before.appUrl;
    config.auth.registration = before.registration;
    config.signInServer.url = undefined;
  });

  const url = (path = '') => `${state.base}${path}`;

  /** The code last emailed from there to an address. */
  const emailedCode = async (email: string) => {
    const sent = Emails.parse(await (await fetch(url('/__emails'))).json());

    return sent.findLast((mail) => mail.to === email)?.subject.slice(0, 6) ?? '';
  };

  /** A new browser, with what a person does on the sign-in pages. */
  const browser = () => {
    const own = browserWith();
    const id = () => own.api(url());

    return {
      ...own,
      id: id(),
      erxes: own.api(core.url('')),
      /** Types the code emailed to `email`, and a name for a new account. */
      prove: async (email: string, fullName?: string) => {
        await id().personal.start({ email });
        await id().personal.verify({ email, code: await emailedCode(email) });

        const person = await id().personal.get({});

        if (fullName && !person.fullName) await id().personal.introduce({ fullName });
      },
      /** The page the sign-in page goes on to: `?next=` of where a visit stopped. */
      goOn: async (way: string[]) => {
        const next = new URL(way.at(-1) ?? '').searchParams.get('next');

        return own.visit(url(next ?? '/home'));
      },
    };
  };

  /** Calls the server as the site `as`, signed with its key, or `key`. */
  const site = async (
    path: 'token' | 'session' | 'session/end',
    body: Record<string, string>,
    { as = SITE, audience = url(), key }: { as?: string; audience?: string; key?: CryptoKey } = {},
  ) => {
    const assertion = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256' })
      .setIssuer(as)
      .setSubject(as)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime('60s')
      .setJti(randomToken(8))
      .sign(key ?? (await keys).privateKey);

    return fetch(url(`/apps/${path}`), {
      method: 'POST',
      body: new URLSearchParams({
        ...body,
        client_id: as,
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: assertion,
      }),
    });
  };

  /** Where erxes sends a signed-out person who wants its page `next`. */
  const start = (next: string) => core.url(`${SIGN_IN_START}?next=${encodeURIComponent(next)}`);

  /** Nara, signed up at the sign-in server and on to erxes. */
  const nara = async (next = '/', email = NARA.email) => {
    const own = browser();
    const way = await own.visit(start(next));

    await own.prove(email, NARA.name);

    return { ...own, way: await own.goOn(way) };
  };

  /** Where the site sends its people, with what `changed` makes wrong. */
  const authorizeUrl = (verifier: string, changed: Record<string, string | undefined> = {}) => {
    const address = new URL(url('/authorize'));

    Object.entries({
      client_id: SITE,
      response_type: 'code',
      redirect_uri: SITE_CALLBACK,
      state: 'state-of-the-site',
      code_challenge: sha256(verifier, 'base64url'),
      code_challenge_method: 'S256',
      ...changed,
    }).forEach(([name, value]) => {
      if (value !== undefined) address.searchParams.set(name, value);
    });

    return address.href;
  };

  /** The site trades a code for the person and their session. */
  const trade = (code: string, verifier: string, changed: Record<string, string> = {}) =>
    site('token', {
      grant_type: 'authorization_code',
      code,
      redirect_uri: SITE_CALLBACK,
      code_verifier: verifier,
      ...changed,
    });

  return { url, browser, emailedCode, site, start, nara, authorizeUrl, trade };
};
