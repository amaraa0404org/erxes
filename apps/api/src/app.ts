import { db } from '@erxes/core-db';
import { sql } from 'drizzle-orm';
import express, { type Express } from 'express';
import type { Logger } from 'pino';
import { logger } from '~/logger';
import { apiReference } from '~/http/apiReference';
import { authenticate } from '~/http/auth';
import { createRateLimits } from '~/http/rateLimit';
import { requestContext } from '~/http/requestContext';
import { requestLogger } from '~/http/requestLogger';
import { auditExportRouter } from '~/modules/audit/audit.http';
import { downloadRouter, publicFilesRouter, signedFilesRouter } from '~/modules/files/files.http';
import { streamRouter } from '~/modules/live/stream.http';
import { registerAgent, registerMadeAgents, registerPluginAgents } from '~/modules/agents/names';
import { pluginAgent } from '~/modules/agents/pluginAgent';
import { assistantAgent } from '~/modules/assistant/agent';
import { publicArtifactsRouter } from '~/modules/assistant/artifacts.http';
import { madeAgent } from '~/modules/agents/madeAgent';
import { answerError, fail } from '~/http/errors';
import { isDraining } from '~/lib/lifecycle';
import { publicJwks } from '~/lib/signing';
import { mcpRoutes } from '~/modules/mcp/mcp.http';
import { movingRouter } from '~/modules/moving/moving.http';
import { oauthRoutes } from '~/modules/oauth/oauth.http';
import { pictureSize, picturesRouter } from '~/modules/customerAuth/customerPictures';
import { customerCors } from '~/modules/customerAuth/customerPortals';
import { paymentCallbackRouter } from '~/modules/payments/payments.http';
import { broadcastLinksRouter } from '~/modules/broadcasts/broadcasts.http';
import { emailEventsRouter } from '~/modules/email/events/events.http';
import { automationHooksRouter } from '~/modules/automations/hooks.http';
import { appHooksRouter } from '~/modules/integrations/appHooks.http';
import { oauthCallbackRouter } from '~/modules/integrations/oauth.http';
import { mcpOAuthRouter } from '~/modules/mcpClient/oauth.http';
import { personalAvatarRouter } from '~/modules/personal/avatar.http';
import { personStreamRouter } from '~/modules/personal/stream.http';
import { openSwitch } from '~/modules/auth/organizationSwitch.http';
import { signInMethodsRouter } from '~/modules/auth/signInMethods.http';
import { signInServerRouter } from '~/modules/signInServer/signInServer.http';
import { githubAppRouter } from '~/modules/integrations/githubApp.http';
import { pluginPublicRouter } from '~/modules/plugins/pluginPublic.http';
import { coreApi, openApiDocument } from '~/rpc';
import { extensionsRouter } from '~/extensions/extensions.http';
import { noteLastUse } from '~/modules/organizations/lastUse';
import { standingGuard } from '~/modules/plans/plans.service';
import { supportLogin } from '~/modules/supportAccess/supportLogin';
import { legacyFilesRouter } from './modules/files/legacyFiles.http';

/** Where plugins, customers and portals' servers trade a secret or a token for a new token. */
const TOKEN_PATHS = [
  '/core/v1/plugins/token',
  '/core/v1/portal/auth/refresh',
  '/core/v1/portal/auth/social',
  '/core/v1/portal-auth/token',
];

/** Where customers ask for and type sign-up and sign-in codes. */
const CUSTOMER_CODE_PATHS = [
  '/core/v1/portal/auth/sign-up',
  '/core/v1/portal/auth/sign-up/confirm',
  '/core/v1/portal/auth/code',
  '/core/v1/portal/auth/sign-in',
  '/core/v1/portal/auth/sign-in/password',
  '/core/v1/portal/auth/password/reset',
  '/core/v1/portal/me/logins',
  '/core/v1/portal/me/logins/confirm',
];

/** The agents this server runs: the assistant, those admins make and plugins' own. */
const registerAgents = () => {
  registerAgent(assistantAgent);
  registerMadeAgents(madeAgent);
  registerPluginAgents(pluginAgent);
};

const SIGN_IN_PATHS = [
  '/core/v1/personal/start',
  '/core/v1/personal/verify',
  '/core/v1/personal/introduce',
  '/core/v1/personal/2fa',
  '/core/v1/personal/claim',
  '/core/v1/personal/unlock',
  '/core/v1/personal/confirm',
  '/core/v1/personal/passkey/sign-in',
  '/core/v1/personal/workspace',
  '/core/v1/auth/confirm',
  '/core/v1/auth/sign-in',
  '/core/v1/auth/sign-in/2fa',
  '/core/v1/setup',
  '/core/v1/auth/password-reset',
  '/core/v1/auth/invitation',
  '/core/v1/email/reply-tos/confirm',
];

/** Who may call core's portal API from a browser, and how often: before anything else on its paths. */
const portalLimits = (app: Express, limit: ReturnType<typeof createRateLimits>) => {
  // Portals call these from their own origins (decision 42).
  // A publishable portal key is traded from them too.
  app.use(['/core/v1/portal', '/core/v1/portal-auth'], customerCors);
  app.use(CUSTOMER_CODE_PATHS, limit.customerCode);
  app.use('/core/v1/portal/contact', limit.portalContact);
  app.use('/core/v1/portal/me/picture', limit.customerPicture, pictureSize);
};

export const createApp = (log: Logger = logger): Express => {
  const app = express();
  const limit = createRateLimits();

  registerAgents();

  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.use(requestLogger(log));
  app.use(requestContext);

  // A workspace's old address: people's pages go on to today's, calls are answered as here.
  app.use('/core/v1/arrive', limit.signInMethod);
  app.use(movingRouter);

  // Signed file links stream bytes: before the JSON parser and sign-in.
  app.use('/core/v1/files/signed', limit.upload, signedFilesRouter);

  portalLimits(app, limit);

  // Guessing passwords and secrets: limited per address before anything else.
  app.use(SIGN_IN_PATHS, limit.signIn);

  // The server's own extensions: their calls keep their raw bodies, and they sign people in themselves.
  app.use('/core/v1', extensionsRouter(limit.pluginPublic));

  // erxes support opening a workspace with a link erxes.io signed.
  app.get('/core/v1/support-login', limit.signInMethod, supportLogin);

  // A member opening another of their organisations: a signed link, no sign-in.
  app.get('/core/v1/auth/switch', limit.organizationSwitch, openSwitch);

  // erxes 3.x file links (`<api>/read-file?key=`), at its path and core's: no sign-in, as in 3.x.
  app.use(['/core/v1', '/gateway'], legacyFilesRouter);

  // Callers outside erxes reaching a plugin for one organisation: their raw bodies, no sign-in.
  app.use('/core/v1', pluginPublicRouter(limit.pluginPublic));

  // Email providers report bounces, complaints and deliveries: signed raw bodies, no sign-in.
  app.use('/core/v1', emailEventsRouter(limit.emailEvents));

  app.use('/core/v1', automationHooksRouter(limit.automationHooks));

  app.use('/core/v1', appHooksRouter(limit.appHooks));

  // Signing in at a server of its own, or with Google or another method on its page, and back.
  app.use(['/core/v1/sign-in', '/core/v1/personal/passkey/start'], limit.signInMethod);
  app.use(signInServerRouter);
  app.use('/core/v1/sign-in', signInMethodsRouter);

  app.use('/core/v1', oauthCallbackRouter, githubAppRouter, mcpOAuthRouter);

  app.use(express.json({ limit: '1mb' }));
  app.use(TOKEN_PATHS, limit.token);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Ready for traffic: the database answers and the server isn't shutting down.
  app.get('/ready', async (req, res) => {
    if (isDraining()) {
      res.status(503).json({ status: 'draining' });

      return;
    }

    const answered = await db()
      .execute(sql`SELECT 1`)
      .then(
        () => true,
        (error: unknown) => {
          req.log.warn({ err: error }, 'not ready: the database does not answer');

          return false;
        },
      );

    res.status(answered ? 200 : 503).json({ status: answered ? 'ok' : 'unavailable' });
  });

  app.get('/core/v1/openapi.json', openApiDocument);
  // The references Settings › Developer shows: what members, or customers, can call.
  app.get('/core/v1/openapi/member.json', apiReference('member'));
  app.get('/core/v1/openapi/portal.json', apiReference('portal'));

  // Core's public signing keys: plugins verify plugin tokens and auditors
  // verify audit checkpoints with them.
  app.get('/core/v1/.well-known/jwks.json', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=300').json(publicJwks());
  });

  // Payment gateways call back here: signed addresses, confirmed with the gateway.
  app.use('/core/v1', paymentCallbackRouter);

  // A broadcast's own links: unsubscribe, open pixel, tracked clicks (signed per recipient).
  app.use('/core/v1', broadcastLinksRouter);

  // Pictures in emails: files uploaded as public, which mail clients fetch with no sign-in.
  app.use('/core/v1', publicFilesRouter);

  // Personal profile photos: authenticated via session cookie, authorized for self or shared workspace teammates.
  app.use('/core/v1', personalAvatarRouter);

  // Customers' pictures, which portals show with no sign-in: a signed address per file.
  app.use('/core/v1', picturesRouter);

  // Reports members published: static pages anyone with the link opens.
  app.use('/core/v1/artifacts', limit.publicArtifact, publicArtifactsRouter);

  // OAuth 2.1 / OpenID Connect, for plugins' own apps and MCP clients: its own authentication.
  app.use(oauthRoutes({ register: limit.oauthRegister, token: limit.oauth }));
  // The MCP server: apps and API keys acting as a member, signed in its own way.
  app.use(mcpRoutes({ calls: limit.mcp }));

  // Every /core/v1 route needs a signed-in member or a plugin key.
  app.use(
    '/core/v1',
    authenticate,
    standingGuard,
    noteLastUse,
    streamRouter,
    personStreamRouter,
    downloadRouter,
    auditExportRouter,
    coreApi,
  );

  app.use(() => {
    throw fail('NOT_FOUND', 'No such route');
  });
  app.use(answerError);

  return app;
};
