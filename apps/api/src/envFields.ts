import {
  ASSISTANT_CUSTOM_PROVIDER_LIMIT,
  ASSISTANT_PROVIDER_ID,
  AssistantModelId,
  BuiltinAssistantProvider,
} from '@erxes/core-contract';
import { isPattern } from '@erxes/core-contract/oldAddresses';
import { BOOLEAN_STRINGS } from '@erxes/core-db/enums';
import { z } from 'zod';
import { isPublicKey } from '~/lib/crypto';
import { secretsIn } from '~/lib/keyLists';

/** The kinds of value `env.ts` reads. Blank counts as unset; values are trimmed. */
export const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    schema.optional(),
  );

export const text = optional(z.string());

export const flag = optional(z.enum(BOOLEAN_STRINGS).transform((value) => value === 'true'));

export const positive = (fallback: number) =>
  optional(z.coerce.number().positive()).transform((value) => value ?? fallback);

export const baseUrl = (fallback: string) =>
  optional(z.url())
    .transform((value) => value ?? fallback)
    .transform((value) => value.replace(/\/+$/, ''));

export const overrideUrl = optional(z.url()).transform((value) => value?.replace(/\/+$/, ''));

export const list = optional(z.string()).transform((value) =>
  (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean),
);

/** Addresses workspaces had before, each with `{subdomain}` where the workspace's name was. */
export const oldAddresses = list
  .transform((patterns) => patterns.map((pattern) => pattern.replace(/\/+$/, '')))
  .pipe(
    z.array(
      z
        .string()
        .refine(
          (pattern) => /^https?:\/\//.test(pattern) && isPattern(pattern),
          'addresses such as https://{subdomain}.old.example.com, comma-separated',
        ),
    ),
  );

export const secrets = optional(z.string()).transform(secretsIn);

const OAuthApp = z.object({ clientId: z.string().min(1), clientSecret: z.string().min(1) });

/** OAuth apps by key, as JSON: `{"<key>":{"clientId":"…","clientSecret":"…"}}`. */
export const oauthApps = optional(z.string())
  .transform((value, ctx) => {
    if (!value) return {};

    try {
      return z.record(z.string(), OAuthApp).parse(JSON.parse(value));
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: 'JSON: {"<key>":{"clientId":"…","clientSecret":"…"}}',
      });

      return z.NEVER;
    }
  })
  .pipe(z.record(z.string(), OAuthApp));

const CUSTOM_PROVIDER_APIS = [
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
] as const;

const ModelId = z.string().trim().pipe(AssistantModelId);

const CustomProvider = z.strictObject({
  id: z
    .string()
    .regex(ASSISTANT_PROVIDER_ID, 'id: lowercase letters, digits and dashes, up to 32')
    .refine((id) => !BuiltinAssistantProvider.safeParse(id).success, 'id: a built-in provider'),
  name: z.string().trim().min(1),
  baseUrl: z.url({ protocol: /^https?$/ }).transform((value) => value.replace(/\/+$/, '')),
  apiKey: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined),
  api: z.enum(CUSTOM_PROVIDER_APIS).default('openai-completions'),
  defaultModel: ModelId.optional(),
  models: z.array(ModelId).default([]),
  headers: z.record(z.string(), z.string()).default({}),
  modelLabel: z.string().trim().min(1).optional(),
  discoverModels: z.boolean().default(true),
  exclusive: z.boolean().default(false),
});

export type CustomProvider = z.infer<typeof CustomProvider>;

const CustomProviders = z
  .array(CustomProvider)
  .max(ASSISTANT_CUSTOM_PROVIDER_LIMIT)
  .superRefine((providers, ctx) => {
    const ids = providers.map((provider) => provider.id);

    for (const [index, id] of ids.entries()) {
      if (ids.indexOf(id) !== index) {
        ctx.addIssue({ code: 'custom', path: [index, 'id'], message: `id: ${id} is used twice` });
      }
    }

    for (const [index, provider] of providers.entries()) {
      if (!provider.exclusive && provider.modelLabel !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'modelLabel'],
          message: 'modelLabel: only used with exclusive: true',
        });
      }
    }

    const exclusive = providers.flatMap((provider, index) => (provider.exclusive ? [index] : []));

    for (const index of exclusive.slice(1)) {
      ctx.addIssue({
        code: 'custom',
        path: [index, 'exclusive'],
        message: 'exclusive: only one provider may be exclusive',
      });
    }

    for (const index of exclusive) {
      const provider = providers[index];

      if (provider && !provider.defaultModel && !provider.models.length) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'defaultModel'],
          message: 'exclusive: set defaultModel or models',
        });
      }
    }
  });

export const customProviders = optional(z.string())
  .transform((value, ctx) => {
    if (!value) return [];

    try {
      const parsed: unknown = JSON.parse(value);

      return parsed;
    } catch {
      ctx.addIssue({
        code: 'custom',
        message: 'JSON: [{"id":"…","name":"…","baseUrl":"https://…/v1"}]',
      });

      return z.NEVER;
    }
  })
  .pipe(CustomProviders);

const PLUGIN_NAME = /^[a-z][a-z0-9_]{0,39}$/;

/** A P-256 public key erxes.io signs "Open as support" links with; only the public part is kept. */
const SupportKey = z.object({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  kid: z.string().min(1),
  x: z.string().min(1),
  y: z.string().min(1),
});

export const supportJwks = optional(z.string()).transform((value, ctx) => {
  if (!value) return [];

  try {
    return z.array(SupportKey).parse(JSON.parse(value));
  } catch {
    ctx.addIssue({
      code: 'custom',
      message: 'SUPPORT_LOGIN_JWKS is JSON: [{"kty":"EC","crv":"P-256","kid":"…","x":"…","y":"…"}]',
    });

    return z.NEVER;
  }
});

const SignInApps = z.record(
  z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,39}$/)
    .refine((id) => id !== 'erxes' && id !== 'id'),
  z.object({
    /** Where people may come back to, each spelled exactly. */
    callbacks: z.array(z.url({ protocol: /^https?$/ })).min(1),
    /** Its P-256 public key: it signs its calls with the private one. */
    key: z
      .object({ kty: z.literal('EC'), crv: z.literal('P-256'), x: z.string(), y: z.string() })
      .refine(isPublicKey),
  }),
);

/** Sites a sign-in server signs in to besides erxes, by name. */
export const signInApps = optional(z.string()).transform((value, ctx) => {
  if (!value) return {};

  try {
    return SignInApps.parse(JSON.parse(value));
  } catch {
    ctx.addIssue({
      code: 'custom',
      message:
        'SIGN_IN_APPS is JSON, each key a real P-256 public key: {"<name>":{"callbacks":["https://…"],"key":{"kty":"EC","crv":"P-256","x":"…","y":"…"}}}',
    });

    return z.NEVER;
  }
});

/**
 * Plugin client secrets, `hr:<secret>,ecom:<secret>`, as secret → plugin name.
 * They are registered (hashed) in `core_plugins` at startup; a plugin trades
 * its secret for short-lived tokens (`POST /core/v1/plugins/token`) and never
 * sends it on API calls. `pnpm plugin:secret <name>` rotates one.
 */
export const pluginKeys = optional(z.string()).transform((value, ctx) => {
  const keys = new Map<string, string>();

  for (const entry of (value ?? '').split(',')) {
    const separator = entry.indexOf(':');
    const name = entry.slice(0, separator).trim().toLowerCase();
    const secret = entry.slice(separator + 1).trim();

    if (separator < 1 || !secret) continue;

    if (!PLUGIN_NAME.test(name) || name === 'core') {
      ctx.addIssue({ code: 'custom', message: `"${name}" is not a valid plugin name` });
    } else if (secret.length < 32) {
      ctx.addIssue({
        code: 'custom',
        message: `the key for "${name}" needs 32 characters or more`,
      });
    } else {
      keys.set(secret, name);
    }
  }

  return keys;
});
