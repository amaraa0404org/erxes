import { z } from 'zod';
import { readSigned } from './signedToken';

/** JOSE `typ` and audience of plugin access tokens (`POST /plugins/token`). */
export const PLUGIN_TOKEN = { typ: 'erxes-plugin-access+jwt', audience: 'erxes-core' };

export const PluginClaims = z.object({
  sub: z.string(),
  org: z.string().optional(),
  scope: z.string().optional(),
});

/** The organisation a plugin's token signed with core's `signingKey` is for; none for any other. */
export const pluginOrg = async (token: string, signingKey: string) =>
  (await readSigned(token, signingKey, PLUGIN_TOKEN, PluginClaims))?.org;
