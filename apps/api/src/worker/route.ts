import { subdomainAt } from '@erxes/core-contract/oldAddresses';
import { ORG_QUERY } from '@erxes/core-contract/workspacePaths';
import { decodeJwt } from 'jose';
import { verifyAccessToken } from '~/http/accessToken';
import { memberSessionsIn, sessionFor } from '~/http/memberCookies';
import { orgOfPage } from '~/http/orgOfPage';
import { pluginOrg } from '~/http/pluginToken';
import { readCookies, SESSION_COOKIE } from '~/http/readCookies';
import { verifyWorkspacesToken, WORKSPACES_COOKIE } from '~/http/workspacesCookie';

/** The core that works for every organisation: the job queue, schedules, live updates. */
export const BACKGROUND = 'background';

const ORG = 'org:';

/**
 * How many cores share the calls no session names an organisation for, and those of plugins' servers.
 * Each more is awake, and paid for, as long.
 */
const PUBLIC_CORES = 2;

/** The core that serves one organisation. */
export const coreOfOrg = (orgId: string) => `${ORG}${orgId}`;

/** The organisation a core serves; null for one that serves any. */
export const orgOfCore = (name: string) => (name.startsWith(ORG) ? name.slice(ORG.length) : null);

/** One of the cores anyone's calls are shared among, always the same for a `key`. */
export const publicCore = (key: string) => {
  let hash = 0;

  for (const char of key) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 1_000_003;

  return `public:${hash % PUBLIC_CORES}`;
};

/** The organisation a token says it is for, unchecked: it only picks among the public cores. */
const claimedOrg = (token: string) => {
  try {
    const { org } = decodeJwt(token);

    return typeof org === 'string' ? org : null;
  } catch {
    return null;
  }
};

/** The address the browser used. */
const hostOf = (request: Request) =>
  request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? '';

/** The workspace a browser's call is for, as `orgOfCall` reads it in core. */
const orgOfCall = (request: Request) => {
  const { pathname, searchParams } = new URL(request.url);

  return (
    request.headers.get('x-erxes-org')?.trim() ||
    searchParams.get(ORG_QUERY)?.trim() ||
    orgOfPage({
      path: pathname,
      referer: request.headers.get('referer'),
      host: hostOf(request),
    })
  );
};

/** What the route reads of core's settings: today's keys first, then the retired ones. */
export interface RouteSettings {
  jwtSecrets: string[];
  /** PEM. */
  signingKeys: string[];
  /** `APP_URLS_RETIRED`. */
  oldUrls: string[];
}

/** The core a call is for, and whether a plugin's server makes it. */
export interface Destination {
  role: string;
  isPlugin: boolean;
}

/** The workspace an old address names: its calls without a session share one public core. */
const oldNameOf = (request: Request, oldUrls: string[]) => subdomainAt(hostOf(request), oldUrls);

/** The core of a call nobody signed in for. */
const coreOfStranger = (request: Request, token: string | undefined, oldUrls: string[]) =>
  publicCore(
    (token && claimedOrg(token)) ||
      oldNameOf(request, oldUrls) ||
      request.headers.get('x-forwarded-for') ||
      '',
  );

/** The core of a browser's call. */
const coreOfBrowser = async (
  request: Request,
  { jwtSecrets, signingKeys, oldUrls }: RouteSettings,
) => {
  const cookies = readCookies(request.headers.get('cookie') ?? '');
  const named = orgOfCall(request);
  const member = sessionFor(await memberSessionsIn(cookies, jwtSecrets), named);

  if (named && member) return coreOfOrg(named);

  const mine = cookies[WORKSPACES_COOKIE];
  const person = mine ? await verifyWorkspacesToken(mine, signingKeys) : undefined;

  if (person)
    return named && person.orgs.includes(named) ? coreOfOrg(named) : publicCore(person.sub);

  return member
    ? coreOfOrg(member.claims.org)
    : coreOfStranger(request, cookies[SESSION_COOKIE], oldUrls);
};

/**
 * The core a request goes to: its organisation's for a member's session, so members who work
 * together share one, and for a plugin's token, so a plugin and a member use one chat in one place.
 * A browser's call goes to the workspace it names, when a session of its own or the person's opens
 * that. Only a token core signed names an organisation, so nobody starts cores by making some up.
 * Any other call (sign-in, webhooks, keys) goes to a public core, always the same one for an
 * organisation or an address. Core itself still checks who is calling.
 */
export const coreFor = async (request: Request, settings: RouteSettings): Promise<Destination> => {
  const [, bearer] = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '') ?? [];

  if (!bearer) return { role: await coreOfBrowser(request, settings), isPlugin: false };

  const session = await verifyAccessToken(bearer, settings.jwtSecrets);

  if (session) return { role: coreOfOrg(session.org), isPlugin: false };

  const plugged = await pluginOrg(bearer, settings.signingKeys);

  return plugged
    ? { role: coreOfOrg(plugged), isPlugin: true }
    : { role: coreOfStranger(request, bearer, settings.oldUrls), isPlugin: false };
};
