import { z } from 'zod';

/** JOSE `typ` and audience of plugin access tokens (`POST /plugins/token`). */
export const PLUGIN_TOKEN = { typ: 'erxes-plugin-access+jwt', audience: 'erxes-core' };

export const PluginClaims = z.object({
  sub: z.string(),
  org: z.string().optional(),
  scope: z.string().optional(),
});
