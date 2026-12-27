import type { Db } from '@erxes/core-db';
import type { Request } from 'express';
import { config } from '~/config';
import { oldNameOf } from '~/http/oldAddress';
import { appLink, atOrganization } from '~/modules/email/email';

/*
 * Where services send people back after they sign in there. It is written down at each service, so
 * it can stay an address people no longer use (`INTEGRATION_OAUTH_CALLBACK_URL`): what arrives
 * there goes on to today's, which holds their session.
 */

const CALLBACK_PATH = '/core/v1/integrations/oauth/callback';

/** The callback address of apps members sign in to, on the scope's organisation's server. */
export const callbackUrl = (tx: Db) => {
  const fixed = config.integrations.oauthCallbackUrl;

  return fixed ? atOrganization(tx, fixed) : appLink(tx, CALLBACK_PATH);
};

/** Another callback, `path`, at the same address. */
export const providerLink = (tx: Db, path: string) => {
  const fixed = config.integrations.oauthCallbackUrl;

  return fixed?.endsWith(CALLBACK_PATH)
    ? atOrganization(tx, `${fixed.slice(0, -CALLBACK_PATH.length)}${path}`)
    : appLink(tx, path);
};

/** Whether a call came to an address people have no session at, and goes on to today's. */
export const isCallbackElsewhere = (req: Request) => {
  const fixed = config.integrations.oauthCallbackUrl;

  return Boolean(
    oldNameOf(req) ||
    (fixed && URL.parse(fixed)?.host === req.host && URL.parse(config.app.url)?.host !== req.host),
  );
};
