import { afterAll, beforeAll, expect } from 'vite-plus/test';
import { z } from 'zod';
import { config } from '~/config';
import { FIELD } from '~/modules/moving/pages';
import { PAT_ACME, type PAT_GLOBEX, useWorkspaces } from './workspaces.fixture';

/** Today's address of every workspace, and what theirs were before. */
export const TODAY = 'https://erxes.example';
const OLD = 'https://{subdomain}.old.example';

export const oldAddressOf = (name: string) => OLD.replace('{subdomain}', name);

export const ACME = oldAddressOf('acme');
export const GLOBEX = oldAddressOf('globex');

/** What a page of the hand-over gives its script. */
const dataOf = (page: string) => {
  const json: unknown = JSON.parse(/const data = (.*);\n/.exec(page)?.[1] ?? 'null');

  return json;
};

const Leaving = z.object({ to: z.string(), ticket: z.string() });

const Rows = z.array(z.tuple([z.string(), z.string()]));

const Arriving = z.object({ to: z.string(), ticket: z.string(), views: Rows, own: Rows });

const Arrived = z.object({ member: z.string().nullable(), own: z.boolean() });

const COOKIE = /^([^=]+)=([^;]*)/;

interface Asked {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

interface Moved {
  ticket: string;
  to: string;
  kept: Record<string, string>;
}

/**
 * A browser that knows two addresses of the server at `at`: it keeps each one's cookies apart, and
 * says where a call comes from as browsers do. `open` goes to a page as a click does, through the
 * hand-over when there is one.
 */
const movingBrowser = (at: (path: string) => string) => {
  const jars = new Map<string, Map<string, string>>();

  const jarOf = (origin: string) => {
    const jar = jars.get(origin) ?? new Map<string, string>();

    jars.set(origin, jar);

    return jar;
  };

  const cookies = (origin: string) =>
    [...jarOf(origin)].map(([name, value]) => `${name}=${value}`).join('; ');

  const ask = async (address: string, { method = 'GET', headers, body }: Asked = {}) => {
    const { origin, host, protocol, pathname, search } = new URL(address);

    const answer = await fetch(at(`${pathname}${search}`), {
      method,
      redirect: 'manual',
      headers: {
        'x-forwarded-host': host,
        'x-forwarded-proto': protocol.slice(0, -1),
        cookie: cookies(origin),
        ...headers,
      },
      body,
    });

    for (const set of answer.headers.getSetCookie()) {
      const [, name = '', value = ''] = COOKIE.exec(set) ?? [];

      if (value) jarOf(origin).set(name, value);
      else jarOf(origin).delete(name);
    }

    return answer;
  };

  /** A call of the page's own, as JSON. */
  const call = (address: string, body?: unknown, headers: Record<string, string> = {}) =>
    ask(address, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        'sec-fetch-site': 'same-origin',
        origin: new URL(address).origin,
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  /** A link clicked, or an address typed. */
  const visit = (address: string) =>
    ask(address, { headers: { 'sec-fetch-dest': 'document', accept: 'text/html' } });

  /** What the old address's page posts: to today's, from `origin`. */
  const post = (origin: string, moved: Moved) =>
    ask(`${TODAY}/core/v1/arrive`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', origin, 'sec-fetch-site': 'cross-site' },
      body: `${FIELD}=${JSON.stringify(moved)}\r\n`,
    });

  const finish = async (ticket: string) =>
    Arrived.parse(await (await call(`${TODAY}/core/v1/arrive/finish`, { ticket })).json());

  /** The first page of the hand-over alone: its ticket, not used yet. */
  const leave = async (address: string) =>
    Leaving.parse(dataOf(await (await visit(address)).text()));

  const open = async (address: string, kept: Record<string, string> = {}) => {
    const { ticket, to } = await leave(address);
    const page = await post(new URL(address).origin, { ticket, to, kept });
    const { views, own: theirs, ...arriving } = Arriving.parse(dataOf(await page.text()));

    return { ...arriving, settings: { views, own: theirs }, ...(await finish(arriving.ticket)) };
  };

  return { ask, call, visit, post, finish, leave, open, cookies, jarOf };
};

type MovingBrowser = ReturnType<typeof movingBrowser>;

/** Signs in at a workspace's old address, or at today's in the one named. */
const signIn = async (
  at: MovingBrowser,
  address: string,
  { email, password }: typeof PAT_GLOBEX,
  organizationId?: string,
) => (await at.call(`${address}/core/v1/auth/sign-in`, { email, password, organizationId })).status;

const Me = z.object({ user: z.object({ id: z.string() }).optional() });

/** The workspaces of `useWorkspaces`, which had an address each before all shared one. */
export const useMovedWorkspaces = () => {
  const { url, oldUrls } = config.app;

  beforeAll(() => {
    Object.assign(config.app, { url: TODAY, oldUrls: [OLD] });
  });

  afterAll(() => {
    Object.assign(config.app, { url, oldUrls });
  });

  const { server, ids } = useWorkspaces();

  const browser = () => movingBrowser(server.url);

  /** A browser signed in at an old address, the way it was before the move. */
  const inAt = async (address: string, who: typeof PAT_GLOBEX) => {
    const at = browser();

    expect(await signIn(at, address, who)).toBe(200);

    return at;
  };

  return {
    ids,
    browser,
    signIn,
    inAt,
    patAtAcme: () => inAt(ACME, PAT_ACME),
    signOut: (at: MovingBrowser, address: string, orgId?: string) =>
      at.call(
        `${address}/core/v1/auth/sign-out`,
        {},
        orgId === undefined ? {} : { 'x-erxes-org': orgId },
      ),
    /** Who the browser is in a workspace at today's address; null when it must sign in. */
    memberNow: async (at: MovingBrowser, orgId: string) => {
      const answer = await at.call(`${TODAY}/core/v1/auth/me`, undefined, { 'x-erxes-org': orgId });

      return Me.parse(await answer.json()).user?.id ?? null;
    },
  };
};
