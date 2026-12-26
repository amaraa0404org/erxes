import { z } from 'zod';

/**
 * "Sign in with erxes" for the plugin's own app (OAuth 2.1 + PKCE): the
 * exact addresses codes may be sent to; `{subdomain}` stands for the
 * organisation's (`https://{subdomain}.hr.erxes.io/auth/callback`).
 */
export const PluginOAuth = z.object({
  redirectUris: z
    .array(
      z
        .string()
        .trim()
        .max(500)
        .regex(/^https?:\/\/[^\s#]+$/, 'an http(s) address without a fragment'),
    )
    .min(1)
    .max(20),
});
