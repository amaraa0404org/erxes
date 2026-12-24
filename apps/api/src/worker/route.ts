import { decodeJwt } from 'jose';
import { verifyAccessToken } from '~/http/accessToken';
import { readCookies, SESSION_COOKIE } from '~/http/readCookies';

/** The core that works for every organisation: the job queue, schedules, live updates. */
export const BACKGROUND = 'background';

const ORG = 'org:';

/** How many cores share the calls no session names an organisation for. */
const PUBLIC_CORES = 4;

/** The core that serves one organisation. */
export const coreOfOrg = (orgId: string) => `${ORG}${orgId}`;

/** The organisation a core serves; null for one that serves any. */
export const orgOfCore = (name: string) => (name.startsWith(ORG) ? name.slice(ORG.length) : null);

const publicCore = (key: string) => {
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

/**
 * The core a request goes to: its organisation's for a member's session, so members who work
 * together share one. Only a session core signed names an organisation, so nobody starts cores by
 * making some up. Any other call (sign-in, webhooks, keys, plugins) goes to a public core, always
 * the same one for an organisation or an address. Core itself still checks who is calling.
 */
export const coreFor = async (request: Request, jwtSecret: string) => {
  const [, bearer] = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '') ?? [];
  const token = bearer ?? readCookies(request.headers.get('cookie') ?? '')[SESSION_COOKIE];
  const session = token ? await verifyAccessToken(token, jwtSecret) : undefined;

  if (session) return coreOfOrg(session.org);

  const org = token ? claimedOrg(token) : null;

  return publicCore(org ?? request.headers.get('x-forwarded-for') ?? '');
};
