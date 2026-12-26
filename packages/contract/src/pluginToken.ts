import { PLUGIN_ACCESS } from '@erxes/core-db/enums';
import { oc } from '@orpc/contract';
import { z } from 'zod';
import { Id } from './common';
import { COMMON_ERRORS, ERRORS } from './errors';
import { PluginName } from './values';

export const TokenResponse = z.object({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  expires_in: z.int(),
  scope: z.string(),
  /** What it may do in `org`, for a plugin that workspaces need access to: its tokens say it too. */
  standing: z.enum(PLUGIN_ACCESS).optional(),
  /**
   * `org` pays for it, or tries it before paying; else left out. Only here: members' browsers hold a
   * plugin's session tokens, and who pays is not its developer's to know.
   */
  pays: z.literal(true).optional(),
});

const { INVALID_CLIENT, NOT_INSTALLED } = ERRORS;

const base = oc.errors({ ...COMMON_ERRORS, INVALID_CLIENT, NOT_INSTALLED });

/** How a plugin's server signs in to core (in `pluginsContract`). */
export const pluginTokenContract = {
  token: base
    .route({
      method: 'POST',
      path: '/plugins/token',
      summary: 'Get a plugin token',
      description:
        'Client credentials → a 15-minute token (ES256). With `org`: to act in an organisation that installed the plugin; without: to update the manifest',
    })
    .input(
      z.object({
        grant_type: z.literal('client_credentials'),
        client_id: PluginName,
        client_secret: z.string().min(32).max(200),
        org: Id.optional(),
      }),
    )
    .output(TokenResponse),
};
