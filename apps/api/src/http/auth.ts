import { type Caller, type Db, enterScope, withOrg } from '@erxes/core-db';
import type { NextFunction, Request, Response } from 'express';
import { decodeProtectedHeader } from 'jose';
import { z } from 'zod';
import { memberSessionOf, memberSessionsOf } from '~/http/memberSessions';
import { isSessionCookie, readCookies } from '~/http/readCookies';
import { publicPaths, recordKeyDenial } from '~/http/access';
import { isCrossSiteWrite } from '~/http/crossSite';
import { fail } from '~/http/errors';
import type { KeyDecision } from '@erxes/core-contract';
import { accessClaimsOf, renewSession, signInEndsAt } from '~/http/session';
import { verifyJwt } from '~/lib/signing';
import { apiKeyOfToken, isApiKey, markKeyUsed, orgAppOf } from '~/modules/apiKeys/apiKeys.service';
import { keyCaller } from '~/modules/apiKeys/keyCaller';
import { resolveMemberChat } from '~/http/memberChat';
import { resolvePlugin } from '~/http/pluginAuth';
import { PLUGIN_TOKEN } from '~/http/pluginToken';
import { memberOf } from '~/http/members';
import { MEMBER_CHAT_TYP } from '~/modules/plugins/memberChat';
import { livePortal } from '~/modules/customerAuth/customerPortals';
import { portalClaimsOfCall } from '~/modules/customerAuth/portalCalls';
import { customerOfToken } from '~/modules/customerAuth/customerSessions';
import { config } from '~/config';
import { personAtWork, personOfCookie } from '~/http/accountSession';
import { orgOfCall, requestedOrg, workspaceUnavailable } from '~/http/requestedOrg';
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

/** How a member signs in, where the account is the member's own (`securityFor('auth')`). */
const MEMBER_SECURITY =
  /^\/auth\/(?:security|confirm|password|sign-out-others|activity|2fa\/[^/]+)\/?$/;

/** Calls that set the session cookie, or change what it signs in: only from erxes' own pages. */
const SIGNS_IN = /^\/(personal\/|auth\/sign-in|x\/)/;

/** Signed file links: the link itself is the permission. */
const isSignedFilePath = (path: string) => path.startsWith('/files/signed/');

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
  const person = await personAtWork(req, res);

  if (!person) throw unauthorized();

  req.personal = person;
  req.sessionId = person.sessionId;
  req.sessionEndsAt = person.endsAt;

  return person;
};

/** A member's own session, as a bearer token or this browser's for the workspace the call names. */
const resolveSession = async (
  req: Request,
  res: Response,
  bearer: string,
  target: string | undefined,
): Promise<Resolved | null> => {
  const claims = bearer ? await accessClaimsOf(bearer) : await memberSessionOf(req, target);
  const member = claims && (await memberOf(claims.org, claims.sub, claims.sv, claims.sid));

  if (!claims || !member) return null;

  if (!bearer) await renewSession(req, res, claims);

  req.sessionEndsAt = new Date((bearer ? claims.exp : signInEndsAt(claims)) * 1000);
  req.sessionVersion = claims.sv;
  req.sessionId = claims.sid;
  req.log.setBindings({ orgId: claims.org, actorId: member.userId });

  return { caller: member, orgId: claims.org };
};

/** Whether this browser's person has workspaces of their own: a page of none is theirs then. */
const personHasWorkspaces = async (req: Request) => {
  const person = await personOfCookie(req);

  return person !== null && (await accessible(person)).length > 0;
};

/**
 * A member's session, else the person's whose account this browser is signed in to; the other way
 * round for a call that names no workspace.
 */
const resolveMember = async (
  req: Request,
  res: Response,
  bearer: string,
  target: string | undefined,
): Promise<Resolved> => {
  if (!bearer) {
    if (!Object.keys(readCookies(req.headers.cookie)).some(isSessionCookie)) throw unauthorized();

    if (isCrossSiteWrite(req)) throw fail('CROSS_SITE', 'Cross-site request blocked');
  }

  const session = await resolveSession(req, res, bearer, target);

  if (session && (bearer || target || !(await personHasWorkspaces(req)))) return session;

  if (bearer) throw unauthorized();

  return enterWorkspace(req, await signedInPerson(req, res), target);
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
  const target = bearer ? requestedOrg(req) : orgOfCall(req);

  // An extension's page about the whole server: the person, in no workspace.
  if (config.auth.multiOrg && req.path.startsWith('/x/') && !bearer && !target) {
    await signedInPerson(req, res);

    return next();
  }

  // Nobody else's token works on the customer's own routes.
  const resolved = /^\/portal\/me(\/|$)/.test(req.path)
    ? await resolveCustomer(req, bearer)
    : typ === PLUGIN_TOKEN.typ
      ? await resolvePlugin(req, bearer)
      : typ === MEMBER_CHAT_TYP
        ? await resolveMemberChat(req, bearer)
        : typ === ORG_APP_ACCESS_TYP
          ? await resolveOrgApp(req, bearer)
          : bearer && isApiKey(bearer)
            ? await resolveApiKey(req, bearer)
            : await resolveMember(req, res, bearer, target);

  // The person's account holds their password and second factor, not their member here.
  if (req.personal && MEMBER_SECURITY.test(req.path))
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

type SessionClaims = NonNullable<Awaited<ReturnType<typeof memberSessionOf>>>;

/** The member a session's token names. */
const memberIn = (claims: SessionClaims) => ({
  userId: claims.sub,
  orgId: claims.org,
  sessionVersion: claims.sv,
  sessionId: claims.sid,
  expiresAt: new Date(claims.exp * 1000),
  /** Unix seconds of the sign-in. */
  since: claims.auth_time ?? claims.iat,
  endsAt: new Date(signInEndsAt(claims) * 1000),
});

/** The member this call's session is, by the browser's cookie or a bearer token. */
export const sessionClaims = async (req: Request) => {
  const bearer = bearerOf(req);

  const claims = bearer ? await accessClaimsOf(bearer) : await memberSessionOf(req, orgOfCall(req));

  return claims && memberIn(claims);
};

/** The members whose own sessions a call holds: a bearer token's, or the browser's of each workspace. */
export const memberSessions = async (req: Request) => {
  const bearer = await (bearerOf(req) ? sessionClaims(req) : null);

  const sessions = bearerOf(req)
    ? bearer
      ? [bearer]
      : []
    : (await memberSessionsOf(req)).map(memberIn);

  const live = await Promise.all(
    sessions.map(({ orgId, userId, sessionVersion, sessionId }) =>
      memberOf(orgId, userId, sessionVersion, sessionId),
    ),
  );

  return sessions.filter((_, index) => live[index]);
};

/**
 * The members this browser acts as, outside the API (a service's redirect back, an app's sign-in):
 * those whose own sessions it holds, and the person's in the other workspaces they can open.
 */
export const membersOfSession = async (req: Request) => {
  const own = await memberSessions(req);
  const person = await personOfCookie(req);
  const rows = person ? await accessible(person) : [];

  return [
    ...own,
    ...rows
      .filter(({ orgId }) => own.every((member) => member.orgId !== orgId))
      .map(({ orgId, userId, version }) => ({ orgId, userId, sessionVersion: version })),
  ];
};
