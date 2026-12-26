import { ORG_QUERY } from '@erxes/core-contract/workspacePaths';
import { decodeJwt } from 'jose';
import { verifyAccessToken } from '~/http/accessToken';
import { pluginOrg } from '~/http/pluginToken';
import { readCookies, SESSION_COOKIE } from '~/http/readCookies';
import { verifyWorkspacesToken, WORKSPACES_COOKIE } from '~/http/workspacesCookie';

/** The core that works for every organisation: the job queue, schedules, live updates. */
export const BACKGROUND = 'background';

const ORG = 'org:';

/** How many cores share the calls no session names an organisation for. */
const PUBLIC_CORES = 4;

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

/** The workspace a person's call names, as `requestedOrg` reads it in core. */
const namedOrg = (request: Request) =>
  request.headers.get('x-erxes-org')?.trim() ||
  new URL(request.url).searchParams.get(ORG_QUERY)?.trim();

export interface Secrets {
  jwtSecret: string;
  signingKey: string;
}

/**
 * The core a request goes to: its organisation's for a member's session, so members who work
 * together share one, and for a plugin's token, so a plugin and a member use one chat in one place.
 * A person's session goes to the workspace the call names, when it is one of theirs. Only a token
 * core signed names an organisation, so nobody starts cores by making some up. Any other call
 * (sign-in, webhooks, keys) goes to a public core, always the same one for an organisation or an
 * address. Core itself still checks who is calling.
 */
export const coreFor = async (request: Request, { jwtSecret, signingKey }: Secrets) => {
  const [, bearer] = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '') ?? [];
  const cookies = readCookies(request.headers.get('cookie') ?? '');
  const token = bearer ?? cookies[SESSION_COOKIE];
  const session = token ? await verifyAccessToken(token, jwtSecret) : undefined;

  if (session) return coreOfOrg(session.org);

  const plugged = bearer ? await pluginOrg(bearer, signingKey) : undefined;

  if (plugged) return coreOfOrg(plugged);

  const mine = bearer ? undefined : cookies[WORKSPACES_COOKIE];
  const person = mine ? await verifyWorkspacesToken(mine, signingKey) : undefined;

  if (person) {
    const named = namedOrg(request);

    return named && person.orgs.includes(named) ? coreOfOrg(named) : publicCore(person.sub);
  }

  const org = token ? claimedOrg(token) : null;

  return publicCore(org ?? request.headers.get('x-forwarded-for') ?? '');
};
