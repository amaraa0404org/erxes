import { organizations, users, withOrg } from '@erxes/core-db';
import { and, eq } from 'drizzle-orm';
import express, { type Request, type RequestHandler, type Response, Router } from 'express';
import { z } from 'zod';
import { ORG_QUERY, orgBasePath, SIGN_IN_PATH } from '@erxes/core-contract';
import { config } from '~/config';
import { personOfCookie } from '~/http/accountSession';
import { membersOfSession } from '~/http/auth';
import { oldNameIn, workspaceNamed } from '~/http/oldAddress';
import { requestedOrg } from '~/http/requestedOrg';
import { ISSUER, verifyJwt } from '~/lib/signing';
import { requireOpenToPrograms } from '~/modules/plans/programs';
import { actsNow } from '~/modules/supportAccess/onVisit';
import { registerClient } from './oauthApps';
import {
  AuthorizeQuery,
  answerTo,
  checkAuthorization,
  consentRequest,
  issueCode,
} from './oauthAuthorize';
import {
  APP_SCOPES,
  apiAt,
  apiBaseOf,
  clientOf,
  newRedirectRefusal,
  type OAuthClient,
  oauthError,
  originOf,
  param,
  ORG_APP_SCOPE,
  redirectAllowed,
  sameHash,
  usable,
} from './oauthClients';
import { exchangeCode, refreshGrant, revokeFamily } from './oauthGrants';

/**
 * OAuth 2.1 with OpenID Connect. Two kinds of client: a plugin's own app ("Sign in with erxes",
 * its manifest lists its redirect addresses, the organisation installing the plugin allows it)
 * and an app acting as the member through the MCP server, which the member allows on the consent
 * page. Authorization code + PKCE (S256) only; access and ID tokens are ES256 JWTs anyone can
 * check with the JWKS; refresh tokens rotate and a reused one revokes its family.
 */
const oauthRouter = Router();

/** RFC 6749 3.1: a parameter sent twice (or nested) is an invalid request. */
const REPEATED = 'Send each parameter once, as text';

/** Where web shows an app's request for the member to allow or refuse. */
const CONSENT_PAGE = '/connect';

/**
 * The member an app would act as: the session's one, or the signed-in person's in the workspace
 * they chose (`erxesOrg`) or the app belongs to. `choose` when they work in several and named none;
 * `outsider` when they are signed in and not a member there. A closed workspace refuses by itself.
 */
const memberOfSession = async (req: Request, client: OAuthClient) => {
  const mine = await membersOfSession(req);
  const orgId = client.kind === 'org' ? client.orgId : requestedOrg(req);

  if (!orgId && mine.length > 1) return 'choose';

  const session = orgId ? mine.find((row) => row.orgId === orgId) : mine[0];
  const chosen = orgId ?? session?.orgId;

  if (chosen) await requireOpenToPrograms(chosen);

  if (!session) {
    // Where workspaces share an address, a member of another alone may have a password here too.
    const signsIn = !mine.length || (config.auth.multiOrg && !(await personOfCookie(req)));

    return signsIn ? null : 'outsider';
  }

  const [row] = await withOrg(session.orgId, (tx) =>
    tx
      .select({ user: users, subdomain: organizations.subdomain })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(and(eq(users.id, session.userId), actsNow(tx)))
      .limit(1),
  );

  if (
    !row ||
    row.user.status !== 'active' ||
    !row.user.canSignIn ||
    row.user.sessionVersion !== session.sessionVersion
  )
    return null;

  return row;
};

/**
 * The base an app knows this server by. A browser that comes from an address the workspace had
 * before says so (`erxesAt`, `pageNow`): the app checks the issuer, and calls on there.
 */
const authorizeBaseOf = async (req: Request) => {
  const at = typeof req.query.erxesAt === 'string' ? req.query.erxesAt : '';
  const name = oldNameIn(at);
  const isTheirs = name && (await workspaceNamed(name)) === requestedOrg(req);

  return isTheirs ? apiAt(new URL(at).origin) : apiBaseOf(req);
};

/** Sign-in, and back to the app's request: an organisation's own app says where to sign in. */
const signInFor = (req: Request, client: OAuthClient) => {
  const next = new URL(req.originalUrl, originOf(req));

  if (config.auth.multiOrg && client.kind === 'org') next.searchParams.set(ORG_QUERY, client.orgId);

  return `${SIGN_IN_PATH}?next=${encodeURIComponent(`${next.pathname}${next.search}`)}`;
};

oauthRouter.get('/authorize', async (req: Request, res: Response) => {
  const { data: query } = AuthorizeQuery.safeParse(req.query);

  if (!query) return oauthError(res, 400, 'invalid_request', REPEATED);

  const client = await clientOf(query.client_id);

  // Until the redirect address is known to be the client's, errors are shown here, never sent there.
  if ('refused' in client) return oauthError(res, 400, 'invalid_client', client.refused);

  if (client.kind !== 'org' && !client.redirectUris.length) {
    return oauthError(res, 400, 'invalid_client', 'Unknown app');
  }

  const redirectUri = query.redirect_uri;

  if (!redirectUri) return oauthError(res, 400, 'invalid_request', 'redirect_uri is required');

  const member = await memberOfSession(req, client);

  if (member === 'choose') {
    return res.redirect(302, `${CONSENT_PAGE}?next=${encodeURIComponent(req.originalUrl)}`);
  }

  if (member === 'outsider') return oauthError(res, 400, 'invalid_client', 'Unknown app');

  if (!member) {
    // Sign in first, then come back here.
    return res.redirect(302, signInFor(req, client));
  }

  const known = redirectAllowed(client, redirectUri, member.subdomain);
  const refusal = known ? null : newRedirectRefusal(client, redirectUri, member.user.id);

  if (refusal) return oauthError(res, 400, 'invalid_request', refusal);

  const checked = checkAuthorization(
    client,
    { ...query, redirect_uri: redirectUri },
    await authorizeBaseOf(req),
  );

  if ('refused' in checked) {
    if (known) return res.redirect(302, checked.refused);

    const answer = new URL(checked.refused).searchParams;

    return oauthError(
      res,
      400,
      answer.get('error') ?? 'invalid_request',
      answer.get('error_description') ?? 'The app sent a request erxes cannot answer',
    );
  }

  const { authorization } = checked;
  const { user } = member;

  // An app acts as the member: they allow it themselves.
  if (client.kind !== 'plugin') {
    const request = await consentRequest(authorization, client, {
      orgId: user.orgId,
      userId: user.id,
    });

    const page = config.auth.multiOrg ? `${orgBasePath(user.orgId)}${CONSENT_PAGE}` : CONSENT_PAGE;

    return res.redirect(302, `${page}?request=${encodeURIComponent(request)}`);
  }

  const answer = await withOrg(user.orgId, async (tx) =>
    (await usable(tx, client))
      ? answerTo(authorization, { code: await issueCode(tx, authorization, user.id) })
      : answerTo(authorization, {
          error: 'access_denied',
          error_description: `${client.title} is not installed in your organisation`,
        }),
  );

  res.redirect(302, answer);
});

const basicCredentials = (header: string | undefined) => {
  if (!header?.startsWith('Basic ')) return null;

  const text = Buffer.from(header.slice(6), 'base64').toString();
  const colon = text.indexOf(':');

  return colon < 0 ? null : { id: text.slice(0, colon), secret: text.slice(colon + 1) };
};

const TokenForm = z.object({
  client_id: param,
  client_secret: param,
  grant_type: param,
  code: param,
  redirect_uri: param,
  code_verifier: param,
  refresh_token: param,
  resource: param,
});

const RevokeForm = z.object({ token: param });

const tokenRouter = Router();

tokenRouter.use(express.urlencoded({ extended: false, limit: '16kb' }));

tokenRouter.post('/token', async (req: Request, res: Response) => {
  const { data: form } = TokenForm.safeParse(req.body);

  res.set('Cache-Control', 'no-store');

  if (!form) return oauthError(res, 400, 'invalid_request', REPEATED);

  const credentials = basicCredentials(req.headers.authorization) ?? {
    id: form.client_id,
    secret: form.client_secret,
  };

  const client = await clientOf(credentials.id);

  if ('refused' in client) return oauthError(res, 401, 'invalid_client', client.refused);

  if (client.kind === 'org' && !sameHash(client.secretHash, credentials.secret ?? '')) {
    return oauthError(res, 401, 'invalid_client', 'The client secret is not valid');
  }

  const grant =
    form.grant_type === 'authorization_code'
      ? await exchangeCode(client, form)
      : form.grant_type === 'refresh_token'
        ? await refreshGrant(client, form)
        : null;

  if (!grant) {
    return oauthError(
      res,
      400,
      'unsupported_grant_type',
      'Use authorization_code or refresh_token',
    );
  }

  return 'tokens' in grant
    ? res.json(grant.tokens)
    : oauthError(res, 400, 'invalid_grant', grant.refused);
});

/** Ends a refresh token's family (logging out of the app). Always 200, as RFC 7009 asks. */
tokenRouter.post('/revoke', async (req: Request, res: Response) => {
  await revokeFamily(RevokeForm.safeParse(req.body).data?.token);

  res.status(200).json({});
});

oauthRouter.use(tokenRouter);

oauthRouter.post('/register', express.json({ limit: '16kb' }), registerClient);

const AccessTokenClaims = z.object({
  sub: z.string(),
  org: z.string(),
  scope: z.string().optional(),
  role: z.string().optional(),
  permissions: z.array(z.string()).optional(),
});

/** OpenID Connect userinfo for a plugin app's access token. */
oauthRouter.get('/userinfo', async (req, res) => {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : '';

  const claims = await verifyJwt(token, AccessTokenClaims, { typ: 'at+jwt' }).catch(() => null);

  if (!claims) {
    oauthError(res, 401, 'invalid_token', 'The access token is not valid');

    return;
  }

  const [row] = await withOrg(claims.org, (tx) =>
    tx
      .select({ user: users, subdomain: organizations.subdomain })
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.orgId))
      .where(and(eq(users.id, claims.sub), actsNow(tx)))
      .limit(1),
  );

  if (!row || row.user.status !== 'active' || !row.user.canSignIn) {
    oauthError(res, 401, 'invalid_token', 'The member is not active');

    return;
  }

  await requireOpenToPrograms(claims.org);

  const scopes = (claims.scope ?? '').split(' ');

  res.json({
    sub: claims.sub,
    org: claims.org,
    organization: row.subdomain,
    role: claims.role,
    permissions: claims.permissions ?? [],
    ...(scopes.includes('email') ? { email: row.user.email, email_verified: true } : {}),
    ...(scopes.includes('profile')
      ? { name: row.user.fullName ?? row.user.email, picture: row.user.avatarUrl }
      : {}),
  });
});

/** The endpoints both kinds of client use, on this request's address. */
const endpointsOf = (base: string) => ({
  authorization_endpoint: `${base}/oauth/authorize`,
  token_endpoint: `${base}/oauth/token`,
  revocation_endpoint: `${base}/oauth/revoke`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
});

/** OpenID Connect discovery for plugins' own apps (addresses relative to where core is reached). */
const openidConfiguration = (req: Request, res: Response) => {
  const base = apiBaseOf(req);

  res.set('Cache-Control', 'public, max-age=300').json({
    issuer: ISSUER,
    ...endpointsOf(base),
    userinfo_endpoint: `${base}/oauth/userinfo`,
    jwks_uri: `${base}/.well-known/jwks.json`,
    scopes_supported: ['openid', 'profile', 'email', 'offline_access'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['ES256'],
    claims_supported: [
      'sub',
      'org',
      'organization',
      'email',
      'email_verified',
      'name',
      'given_name',
      'family_name',
      'picture',
      'nonce',
    ],
  });
};

/**
 * Authorization server metadata (RFC 8414) for apps: the issuer is core's API address, from
 * which this document is found at `/.well-known/oauth-authorization-server/core/v1`. Apps name
 * themselves with a metadata document or register.
 */
const authorizationServerMetadata = (req: Request, res: Response) => {
  const base = apiBaseOf(req);

  res.set('Cache-Control', 'public, max-age=300').json({
    issuer: base,
    ...endpointsOf(base),
    registration_endpoint: `${base}/oauth/register`,
    scopes_supported: [...APP_SCOPES, ORG_APP_SCOPE],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
};

/** OAuth's routes, from the app's root, with the limits they take: they sign in on their own. */
export const oauthRoutes = (limits: { register: RequestHandler; token: RequestHandler }) => {
  const routes = Router();

  routes.use('/core/v1/oauth/register', limits.register);
  routes.use('/core/v1/oauth', limits.token, oauthRouter);
  routes.get('/core/v1/.well-known/openid-configuration', openidConfiguration);
  // RFC 8414 puts the issuer's path after the well-known name; some clients look under it.
  routes.get('/.well-known/oauth-authorization-server/core/v1', authorizationServerMetadata);
  routes.get('/core/v1/.well-known/oauth-authorization-server', authorizationServerMetadata);

  return routes;
};
