import { EMAIL_DRIVERS, FILE_STORAGES, LOG_FORMATS, LOG_LEVELS } from '@erxes/core-db/enums';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  baseUrl,
  customProviders,
  flag,
  list,
  oauthApps,
  optional,
  overrideUrl,
  pluginKeys,
  positive,
  supportJwks,
  text,
} from './envFields';
import { onWorkers } from './lib/platform';

/** Settings that may also come from a file named by `<NAME>_FILE` (Docker and Kubernetes secrets). */
const SECRETS = [
  'DATA_URL',
  'DATA_MIGRATION_URL',
  'DATA_LISTEN_URL',
  'DATA_SSL_CA',
  'CORE_JWT_SECRET',
  'CORE_SIGNING_KEY',
  'CORE_SIGNING_KEYS_RETIRED',
  'CORE_ENCRYPTION_KEY',
  'CORE_ENCRYPTION_KEYS_RETIRED',
  'CORE_PLUGIN_KEYS',
  'EMAIL_SMTP_URL',
  'GOOGLE_SIGN_IN_CLIENT_SECRET',
  'OIDC_CLIENT_SECRET',
  'ASSISTANT_ERXES_TOKEN',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'CLOUDFLARE_ACCESS_KEY_ID',
  'CLOUDFLARE_SECRET_ACCESS_KEY',
  'CLOUDFLARE_API_TOKEN',
  'QUICK_QR_PASSWORD',
  'INTEGRATION_OAUTH_APPS',
  'MCP_OAUTH_APPS',
  'META_APP_SECRET',
  'META_RELAY_KEY',
  'GITHUB_APP_PRIVATE_KEY',
  'ERXES_LICENSE',
  'ERXES_ACTIVATION_KEY',
  'GITHUB_APP_CLIENT_SECRET',
  'ASSISTANT_CUSTOM_PROVIDERS',
  'ASSISTANT_FIREBASE_CREDENTIALS',
] as const;

const readSecret = (name: string) => {
  const file = process.env[`${name}_FILE`];

  return file ? readFileSync(file, 'utf8') : process.env[name];
};

const Env = z
  .object({
    NODE_ENV: text,
    PORT: positive(3400),
    CORE_BIND_HOST: text,

    LOG_LEVEL: optional(z.enum(LOG_LEVELS)),
    LOG_FORMAT: optional(z.enum(LOG_FORMATS)),
    OTEL_EXPORTER_OTLP_ENDPOINT: optional(z.url()),

    DATA_URL: text,
    DATA_MIGRATION_URL: text,
    DATA_RUNTIME_ROLE: text,
    DATA_LISTEN_URL: text,
    DATA_SSL: flag,
    DATA_SSL_CA: text,
    DATA_SSL_INSECURE: flag,
    DATA_POOL_MAX: positive(10),
    DATA_MIGRATE_ON_START: flag,
    DATA_ROLE: text,
    DATA_STATEMENT_TIMEOUT_MS: positive(15_000),

    LIVE_MAX_STREAMS_PER_USER: positive(10),
    CORE_SETUP: flag,

    CORE_JWT_SECRET: text,
    CORE_ACCESS_TOKEN_TTL_SECONDS: positive(3600),
    CORE_SESSION_HOURS: positive(12),
    CORE_MULTI_ORG: flag,
    CORE_ACCOUNT_REGISTRATION: flag,
    CORE_WORKSPACES_PER_PERSON: positive(3),
    // Other ways to sign in: Google, any OpenID Connect provider, and code of your own.
    SIGN_IN_PASSWORD: flag,
    GOOGLE_SIGN_IN_CLIENT_ID: text,
    GOOGLE_SIGN_IN_CLIENT_SECRET: text,
    OIDC_ISSUER: optional(z.url({ protocol: /^https$/, error: 'an https:// address' })),
    OIDC_CLIENT_ID: text,
    OIDC_CLIENT_SECRET: text,
    OIDC_LABEL: text,
    OIDC_TRUST_EMAIL: flag,
    OIDC_DOMAINS: list,
    ERXES_EXTENSIONS: list,
    DEFAULT_SUBDOMAIN: optional(z.string().toLowerCase()),
    FAILED_SIGN_IN_ALERT: positive(10),
    CORE_SIGNING_KEY: text,
    CORE_SIGNING_KEY_DEV_FILE: text,
    CORE_SIGNING_KEYS_RETIRED: text,
    CORE_ENCRYPTION_KEY: text,
    CORE_ENCRYPTION_KEYS_RETIRED: text,
    CORE_PLUGIN_KEYS: pluginKeys,
    PLUGINS_AUTO_INSTALL: flag,

    APP_URL: baseUrl('http://localhost:3500'),

    EMAIL_DRIVER: optional(z.enum(EMAIL_DRIVERS)),
    EMAIL_SMTP_URL: text,
    EMAIL_FROM: text,
    EMAIL_MANAGED: flag,
    SENDGRID_WEBHOOK_PUBLIC_KEY: text,
    SES_CONFIGURATION_SET: text,
    SES_EVENTS_TOPIC_ARNS: list,
    EMAIL_AUTH_HOURLY_CAP: positive(300),

    BROADCAST_PER_MINUTE: positive(600),

    OUTBOUND_ALLOW_PRIVATE: flag,

    ASSISTANT_OPENAI_URL: overrideUrl,
    ASSISTANT_ANTHROPIC_URL: overrideUrl,
    ASSISTANT_OPENROUTER_URL: overrideUrl,
    ASSISTANT_KIMI_URL: overrideUrl,
    ASSISTANT_KIMI_CODE_URL: overrideUrl,
    ASSISTANT_GROK_URL: overrideUrl,
    ASSISTANT_ERXES_URL: overrideUrl,
    ASSISTANT_ERXES_TOKEN: text,
    ASSISTANT_TYPESAFE_URL: overrideUrl,
    ASSISTANT_CUSTOM_PROVIDERS: customProviders,
    ASSISTANT_FIREBASE_CREDENTIALS: text,
    ARTIFACTS_PUBLIC_URL: overrideUrl,
    // QPay QuickQR's vendor account: the names erxes 3.x used, so its settings carry over.
    QUICK_QR_URL: baseUrl('https://quickqr.qpay.mn'),
    QUICK_QR_USERNAME: text,
    QUICK_QR_PASSWORD: text,

    INTEGRATION_OAUTH_APPS: oauthApps,
    MCP_OAUTH_APPS: oauthApps,
    INTEGRATION_OAUTH_CALLBACK_URL: optional(z.url()),
    META_APP_ID: optional(z.string().regex(/^\d+$/, 'META_APP_ID is the Meta app id, digits only')),
    META_APP_SECRET: text,
    GITHUB_APP_ID: optional(z.string().regex(/^\d+$/, 'GITHUB_APP_ID is the App id, digits only')),
    GITHUB_APP_SLUG: text,
    GITHUB_APP_PRIVATE_KEY: optional(z.string().transform((value) => value.replace(/\\n/g, '\n'))),
    GITHUB_APP_CLIENT_ID: text,
    GITHUB_APP_CLIENT_SECRET: text,
    META_RELAY_URL: overrideUrl,
    META_RELAY_KEY: optional(z.string().min(16)),

    // erxes.io, for its AI, licenses and support.
    ERXES_URL: baseUrl('https://erxes.io'),
    // erxes.io's public keys for "Open as support" links: a JSON array of P-256 JWKs with `kid`.
    SUPPORT_LOGIN_JWKS: supportJwks,
    // Self-hosted: the erxes license (a JWT) given by hand, or the server's activation key, with
    // which core fetches it from erxes.io every day. Core verifies it with keys built into it.
    ERXES_LICENSE: text,
    ERXES_ACTIVATION_KEY: text,
    // The build this is (the image's commit), as a self-hosted server reports it to erxes.io.
    VERSION: text,

    FILES_STORAGE: optional(z.string().toLowerCase().pipe(z.enum(FILE_STORAGES))),
    FILES_LOCAL_DIR: text,
    FILES_MAX_SIZE_MB: positive(50),
    // All of one organisation's files in the server's storage; no limit when unset.
    FILES_MAX_TOTAL_MB: optional(z.coerce.number().positive()),
    FILES_LINK_TTL_SECONDS: positive(300),
    FILES_PENDING_TTL_HOURS: positive(24),
    S3_BUCKET: text,
    S3_REGION: text,
    S3_ENDPOINT: text,
    S3_ACCESS_KEY_ID: text,
    S3_SECRET_ACCESS_KEY: text,
    S3_FORCE_PATH_STYLE: flag,
    // Cloudflare (FILES_STORAGE=cloudflare): the names erxes 3.x used, so its settings carry over.
    CLOUDFLARE_ACCOUNT_ID: text,
    CLOUDFLARE_BUCKET_NAME: text,
    CLOUDFLARE_ACCESS_KEY_ID: text,
    CLOUDFLARE_SECRET_ACCESS_KEY: text,
    CLOUDFLARE_USE_CDN: flag,
    CLOUDFLARE_API_TOKEN: text,
    CLOUDFLARE_ACCOUNT_HASH: text,

    AUDIT_RETENTION_DAYS: positive(365),
    NOTIFICATIONS_RETENTION_DAYS: positive(90),
    EVENTS_RETENTION_DAYS: positive(30),
    AUTOMATION_RUN_DETAILS_RETENTION_DAYS: positive(90),

    MASS_DELETE_ALERT: positive(100),
    MASS_DELETE_LIMIT: positive(500),

    COMPUTE_URL: overrideUrl,

    AGENT_MAX_TURNS: optional(z.coerce.number().int().positive()),
    AGENT_RUNS_PER_MINUTE: positive(60),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;

    const problem = (message: string) => ctx.addIssue({ code: 'custom', message });

    if (!env.DATA_URL) problem('DATA_URL (or DATA_URL_FILE) must be set in production');

    if (!env.CORE_JWT_SECRET) {
      problem('CORE_JWT_SECRET (or CORE_JWT_SECRET_FILE) must be set in production');
    }

    if (!env.CORE_ENCRYPTION_KEY) {
      problem(
        'CORE_ENCRYPTION_KEY (or CORE_ENCRYPTION_KEY_FILE) must be set in production: openssl rand -base64 48',
      );
    }

    if (!env.CORE_SIGNING_KEY) {
      problem(
        'CORE_SIGNING_KEY (or CORE_SIGNING_KEY_FILE) must be set in production: openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256',
      );
    }

    if (env.DATA_SSL_INSECURE) {
      problem(
        'DATA_SSL_INSECURE is for development only: give the database CA with DATA_SSL_CA(_FILE)',
      );
    }
  })
  .superRefine((env, ctx) => {
    if (env.CORE_MULTI_ORG && env.APP_URL.includes('{subdomain}')) {
      ctx.addIssue({
        code: 'custom',
        message:
          'CORE_MULTI_ORG serves every organisation at one address: set APP_URL to it, without {subdomain}',
      });
    }

    if (env.EMAIL_DRIVER === 'cloudflare' && !onWorkers) {
      ctx.addIssue({
        code: 'custom',
        message: 'EMAIL_DRIVER=cloudflare works only where core runs on Cloudflare Workers',
      });
    }

    if (
      env.CORE_MULTI_ORG &&
      env.NODE_ENV === 'production' &&
      !env.EMAIL_SMTP_URL &&
      env.EMAIL_DRIVER !== 'cloudflare'
    ) {
      ctx.addIssue({
        code: 'custom',
        message:
          'CORE_MULTI_ORG proves each person by a code sent to their email: set EMAIL_SMTP_URL, or EMAIL_DRIVER=cloudflare on Workers',
      });
    }

    if (!env.GOOGLE_SIGN_IN_CLIENT_ID !== !env.GOOGLE_SIGN_IN_CLIENT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        message: 'Set GOOGLE_SIGN_IN_CLIENT_ID and GOOGLE_SIGN_IN_CLIENT_SECRET together',
      });
    }

    if (new Set([!env.OIDC_ISSUER, !env.OIDC_CLIENT_ID, !env.OIDC_CLIENT_SECRET]).size > 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Set OIDC_ISSUER, OIDC_CLIENT_ID and OIDC_CLIENT_SECRET together',
      });
    }
  })
  .superRefine((env, ctx) => {
    if (!env.META_APP_ID !== !env.META_APP_SECRET) {
      ctx.addIssue({ code: 'custom', message: 'Set META_APP_ID and META_APP_SECRET together' });
    }

    if (!env.META_RELAY_URL !== !env.META_RELAY_KEY) {
      ctx.addIssue({ code: 'custom', message: 'Set META_RELAY_URL and META_RELAY_KEY together' });
    }

    if (env.META_RELAY_URL && !env.META_APP_ID) {
      ctx.addIssue({
        code: 'custom',
        message: "META_RELAY_URL needs META_APP_ID and META_APP_SECRET: the relay's Meta app",
      });
    }

    if (env.META_APP_ID && env.INTEGRATION_OAUTH_APPS.facebook) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Set the Facebook app once: META_APP_ID and META_APP_SECRET, not INTEGRATION_OAUTH_APPS.facebook',
      });
    }

    if (env.FILES_STORAGE === 's3' && !env.S3_BUCKET) {
      ctx.addIssue({ code: 'custom', message: 'FILES_STORAGE=s3 needs S3_BUCKET' });
    }

    if (
      env.FILES_STORAGE === 'cloudflare' &&
      // A Worker's bucket is bound to it.
      !onWorkers &&
      !(
        env.CLOUDFLARE_ACCOUNT_ID &&
        env.CLOUDFLARE_BUCKET_NAME &&
        env.CLOUDFLARE_ACCESS_KEY_ID &&
        env.CLOUDFLARE_SECRET_ACCESS_KEY
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        message:
          'FILES_STORAGE=cloudflare needs CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_BUCKET_NAME, CLOUDFLARE_ACCESS_KEY_ID and CLOUDFLARE_SECRET_ACCESS_KEY',
      });
    }

    if (
      env.CLOUDFLARE_USE_CDN &&
      !(
        env.FILES_STORAGE === 'cloudflare' &&
        env.CLOUDFLARE_API_TOKEN &&
        env.CLOUDFLARE_ACCOUNT_HASH
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        message:
          'CLOUDFLARE_USE_CDN=true needs FILES_STORAGE=cloudflare, CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_HASH',
      });
    }
  });

const parsed = Env.safeParse({
  ...process.env,
  ...Object.fromEntries(SECRETS.map((name) => [name, readSecret(name)])),
});

if (!parsed.success) {
  const problems = parsed.error.issues.map((issue) =>
    issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
  );

  throw new Error(`Invalid settings:\n  ${problems.join('\n  ')}`);
}

/** The environment, checked. `config.ts` shapes it into the settings the code reads. */
export const env = parsed.data;
