import { type Caller, type Db, enterScope, withOrg } from '@erxes/core-db';
import type { NextFunction, Request, Response } from 'express';
import { decodeProtectedHeader } from 'jose';
import { z } from 'zod';
import { readCookies, SESSION_COOKIE } from '~/http/readCookies';
import { publicPaths, recordKeyDenial } from '~/http/access';
import { fail } from '~/http/errors';
import type { KeyDecision } from '@erxes/core-contract';
import { accessClaimsOf, renewSession, signInEndsAt } from '~/http/session';
import { verifyJwt } from '~/lib/signing';
import { apiKeyOfToken, isApiKey, markKeyUsed, orgAppOf } from '~/modules/apiKeys/apiKeys.service';
import { keyCaller } from '~/modules/apiKeys/keyCaller';
import { resolveMemberChat } from '~/http/memberChat';
import { PLUGIN_ACCESS_TYP, resolvePlugin } from '~/http/pluginAuth';
import { memberOf } from '~/http/members';
import { MEMBER_CHAT_TYP } from '~/modules/plugins/memberChat';
import { livePortal } from '~/modules/customerAuth/customerPortals';
import { portalClaimsOfCall } from '~/modules/customerAuth/portalCalls';
import { customerOfToken } from '~/modules/customerAuth/customerSessions';
import { config } from '~/config';
import { personOfCookie, personSessionEndsAt, renewAccountSession } from '~/http/accountSession';
import { requestedOrg, workspaceUnavailable } from '~/http/requestedOrg';
import { accessible, enterWorkspace } from '~/modules/personal/membership';

declare global {
  namespace Express {
    interface Request {
      /** The member token's session version (the live stream ends when it changes). */
      sessionVersion?: number;
      sessionId?: string;
      /** When the sign-in itself ends: past the cookie's next expiry, which renews with use. */
      sessionEndsAt?: Date;
    }
  }
}

const AUDIENCE = 'erxes-core';

const unauthorized = () => fail('UNAUTHORIZED', 'Sign in to continue');

/** Paths under /core/v1 that work without being signed in (public in the access map). */
const PUBLIC_PATHS = new Set([...publicPaths(), '/openapi.json', '/.well-known/jwks.json']);

export const ORG_APP_ACCESS_TYP = 'erxes-app-access+jwt';

/** Plugin and app tokens are ES256 JWTs with their own `typ`; member tokens are not. */
const typOf = (token: string) => {
  try {
    return decodeProtectedHeader(token).typ;
  } catch {
    // Not a JWT at all: the member token check rejects it.
    return undefined;
  }
};

/** Calls that set the session cookie, or change what it signs in: only from erxes' own pages. */
const SIGNS_IN = /^\/(personal\/|auth\/sign-in|x\/)/;

/** Signed file links: the link itself is the permission. */
const isSignedFilePath = (path: string) => path.startsWith('/files/signed/');

/**
 * A cookie-signed change must come from erxes' own pages: browsers send the
 * cookie on cross-site requests too. Bearer-token calls are not affected.
 */
const isCrossSiteWrite = (req: Request) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return false;
  }

  const site = req.headers['sec-fetch-site'];

  if (site) {
    return site !== 'same-origin' && site !== 'none';
  }

  const origin = req.headers.origin;

  return Boolean(origin) && origin !== `${req.protocol}://${req.get('host')}`;
};

interface Resolved {
  caller: Caller;
  orgId: string | null;
}

/**
 * A signed-in customer: their own routes only (`/portal/me`), with the token of the portal they
 * signed in to, while it still signs customers in.
 */
const resolveCustomer = async (req: Request, bearer: string): Promise<Resolved> => {
  const customer = bearer ? await customerOfToken(bearer) : null;

  if (!customer) throw unauthorized();

  // Core's portal API takes the portal's token too, for the portal the customer signed in to.
  const portal = await portalClaimsOfCall(req.get('x-portal-token'), req.get('origin'));

  // A portal that stopped signing customers in ends their sessions.
  if (
    portal.sub !== customer.portalId ||
    portal.org !== customer.orgId ||
    !(await livePortal(portal.sub))
  ) {
    throw unauthorized();
  }

  req.log.setBindings({ orgId: customer.orgId, customerId: customer.customerId });

  const { orgId, ...ids } = customer;

  return { caller: { type: 'customer', ...ids }, orgId };
};

type ApiKeyRow = NonNullable<Awaited<ReturnType<typeof apiKeyOfToken>>>;

/** Refuses the key's call and records why, as its maker. */
const refuseKey = async (key: ApiKeyRow, decision: KeyDecision) => {
  const maker: Caller = { type: 'user', userId: key.userId, role: 'api_key', permissions: [] };

  await enterScope(maker, key.orgId, () => recordKeyDenial(key.id, null, decision));

  return decision.rule === 'expired'
    ? unauthorized()
    : fail('KEY_NOT_ALLOWED', decision.reason, { rule: decision.rule });
};

/** A member key acts as the member, with their role as it is now (keys made before rules). */
const memberKeyCaller = async (key: ApiKeyRow) => {
  if (key.expiresAt && key.expiresAt.getTime() <= Date.now()) {
    throw await refuseKey(key, { allowed: false, rule: 'expired', reason: 'This key has expired' });
  }

  const member = await memberOf(key.orgId, key.userId);

  if (!member) throw unauthorized();

  return { ...member, apiKeyId: key.id };
};

/** The caller a key acts as, or its refusal (recorded on its own: `withOrgDetached`). */
const keyCallerOf = async (req: Request, tx: Db, key: ApiKeyRow): Promise<Caller> => {
  if (key.kind === 'member') return memberKeyCaller(key);

  const result = await keyCaller(tx, key, req.ip ?? null);

  if ('denied' in result) throw await refuseKey(key, result.denied);

  return result.caller;
};

/**
 * An API key: a member key, or a regular or management key with its rules. Its checks and
 * marking it used share one transaction of its organisation.
 */
const resolveApiKey = async (req: Request, token: string): Promise<Resolved> => {
  const key = await apiKeyOfToken(token);

  if (!key) throw unauthorized();

  const who = await withOrg(key.orgId, async (tx) => {
    const caller = await keyCallerOf(req, tx, key);

    await markKeyUsed(key.orgId, key.id);

    return caller;
  });

  req.log.setBindings({ orgId: key.orgId, actorId: key.userId, apiKeyId: key.id });

  return { caller: who, orgId: key.orgId };
};

const AppTokenClaims = z.object({
  sub: z.string(),
  org: z.string(),
  sv: z.int(),
  client_id: z.string(),
});

const resolveOrgApp = async (req: Request, token: string): Promise<Resolved> => {
  const claims = await verifyJwt(token, AppTokenClaims, {
    typ: ORG_APP_ACCESS_TYP,
    audience: AUDIENCE,
  }).catch(() => null);

  const member = claims && (await memberOf(claims.org, claims.sub, claims.sv));

  if (!claims || !member) throw unauthorized();

  const who = await withOrg(claims.org, async (tx) => {
    const app = await orgAppOf(tx, claims.client_id);

    if (!app) throw unauthorized();

    const caller = await keyCallerOf(req, tx, { ...app, userId: member.userId });

    await markKeyUsed(claims.org, app.id);

    return caller;
  });

  req.log.setBindings({ orgId: claims.org, actorId: member.userId, apiKeyId: claims.client_id });

  return { caller: who, orgId: claims.org };
};

/** The person whose account this browser is signed in to; their cookie is renewed with use. */
const signedInPerson = async (req: Request, res: Response) => {
  const person = await personOfCookie(req);

  if (!person) throw unauthorized();

  await renewAccountSession(req, res, person);

  req.personal = person;
  req.sessionId = person.sessionId;
  req.sessionEndsAt = new Date(personSessionEndsAt(person) * 1000);

  return person;
};

const resolveMember = async (
  req: Request,
  res: Response,
  bearer: string,
  target: string | undefined,
): Promise<Resolved> => {
  const cookie = bearer ? '' : (readCookies(req.headers.cookie)[SESSION_COOKIE] ?? '');
  const token = bearer || cookie;

  if (!token) throw unauthorized();

  if (cookie && isCrossSiteWrite(req)) {
    throw fail('CROSS_SITE', 'Cross-site request blocked');
  }

  const claims = await accessClaimsOf(token);

  if (!claims && cookie) {
    const person = await signedInPerson(req, res);

    return enterWorkspace(req, person, target);
  }

  const member = claims && (await memberOf(claims.org, claims.sub, claims.sv));

  if (!claims || !member) throw unauthorized();

  if (cookie) await renewSession(req, res, claims);

  req.sessionEndsAt = new Date((cookie ? signInEndsAt(claims) : claims.exp) * 1000);

  req.sessionVersion = claims.sv;
  req.sessionId = claims.sid;
  req.log.setBindings({ orgId: claims.org, actorId: member.userId });

  return { caller: member, orgId: claims.org };
};

const bearerOf = (req: Request) => {
  const header = req.headers.authorization ?? '';

  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
};

/**
 * Requires a valid access token (Bearer header, or the session cookie set at
 * sign-in) and runs the rest of the request with its caller and organisation
 * in scope (`caller()`, `scopedOrgId()` from `@erxes/core-db`).
 */
export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  if (SIGNS_IN.test(req.path) && isCrossSiteWrite(req)) {
    throw fail('CROSS_SITE', 'Cross-site request blocked');
  }

  if (req.path.startsWith('/personal/')) {
    if (!config.auth.multiOrg) throw fail('NOT_ENABLED', 'Personal accounts are disabled');

    if (PUBLIC_PATHS.has(req.path)) return next();

    if (req.headers.authorization) throw unauthorized();

    await signedInPerson(req, res);

    return next();
  }

  if (PUBLIC_PATHS.has(req.path) || isSignedFilePath(req.path)) {
    return next();
  }

  const bearer = bearerOf(req);
  const typ = bearer ? typOf(bearer) : undefined;
  const target = requestedOrg(req);

  // An extension's page about the whole server: the person, in no workspace.
  if (config.auth.multiOrg && req.path.startsWith('/x/') && !bearer && !target) {
    await signedInPerson(req, res);

    return next();
  }

  // Nobody else's token works on the customer's own routes.
  const resolved = /^\/portal\/me(\/|$)/.test(req.path)
    ? await resolveCustomer(req, bearer)
    : typ === PLUGIN_ACCESS_TYP
      ? await resolvePlugin(req, bearer)
      : typ === MEMBER_CHAT_TYP
        ? await resolveMemberChat(req, bearer)
        : typ === ORG_APP_ACCESS_TYP
          ? await resolveOrgApp(req, bearer)
          : bearer && isApiKey(bearer)
            ? await resolveApiKey(req, bearer)
            : await resolveMember(req, res, bearer, target);

  // The person's account holds their password and second factor, not their member here.
  if (
    req.personal &&
    (req.path === '/auth/password' ||
      req.path === '/auth/sign-out-everywhere' ||
      req.path.startsWith('/auth/2fa/'))
  )
    throw fail('NOT_ALLOWED', 'Manage account security in Profile');

  // Every caller acts in the organisation the request names, or the request fails.
  if (target && resolved.orgId !== target) throw workspaceUnavailable();

  enterScope(resolved.caller, resolved.orgId, next);
};

/**
 * A caller of the MCP server at `resource`: an app's token for it (OAuth), acting as the member
 * while their session version holds, or an API key with its rules. Bearer only: a session cookie
 * never reaches the MCP server. Null for a token that isn't one; a refused key throws its refusal.
 */
export const mcpCallerOf = async (
  req: Request,
  bearer: string,
  resource: string,
): Promise<Resolved | null> => {
  if (isApiKey(bearer)) {
    const { caller, orgId } = await resolveApiKey(req, bearer);

    return { caller: caller.type === 'user' ? { ...caller, via: 'mcp' } : caller, orgId };
  }

  const claims = await verifyJwt(bearer, AppTokenClaims, {
    typ: 'at+jwt',
    audience: resource,
  }).catch(() => null);

  const member = claims && (await memberOf(claims.org, claims.sub, claims.sv));

  if (!claims || !member) return null;

  req.log.setBindings({ orgId: claims.org, actorId: member.userId, clientId: claims.client_id });

  return { caller: { ...member, via: 'mcp' }, orgId: claims.org };
};

/** The member token a browser holds; `bearer` also takes one sent as a bearer. */
export const sessionClaims = async (req: Request, options?: { bearer: true }) => {
  const token =
    readCookies(req.headers.cookie)[SESSION_COOKIE] || (options?.bearer && bearerOf(req));

  const claims = token ? await accessClaimsOf(token) : null;

  return (
    claims && {
      userId: claims.sub,
      orgId: claims.org,
      sessionVersion: claims.sv,
      sessionId: claims.sid,
    }
  );
};

/**
 * The members this browser's session acts as, outside the API (a service's redirect back, an
 * app's sign-in): the person's in every workspace they can open, or the one member session's.
 */
export const membersOfSession = async (req: Request) => {
  const person = await personOfCookie(req);

  if (person) {
    const rows = await accessible(person);

    return rows.map(({ orgId, userId, version }) => ({ orgId, userId, sessionVersion: version }));
  }

  const claims = await sessionClaims(req);

  return claims ? [claims] : [];
};
