CREATE TABLE "core_account_events" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"action" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_account_events_action_check" CHECK ("core_account_events"."action" IN ('account.created', 'account.updated', 'account.signed_in', 'account.sign_in_failed', 'account.password_changed', 'account.method_connected', 'account.method_removed', 'account.two_factor_enabled', 'account.two_factor_disabled', 'account.sessions_ended'))
);
--> statement-breakpoint
CREATE TABLE "core_account_members" (
	"org_id" text DEFAULT nullif(current_setting('app.org_id', true), '') NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"session_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_account_members_pkey" PRIMARY KEY("org_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "core_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text,
	"first_name" text,
	"last_name" text,
	"avatar_url" text,
	"avatar_key" text,
	"avatar_content_type" text,
	"phone" text,
	"description" text,
	"links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"timezone" text,
	"language" text,
	"appearance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notify_by_email" boolean DEFAULT true NOT NULL,
	"notify_in_browser" boolean DEFAULT true NOT NULL,
	"notification_groups" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"assistant_body" text DEFAULT 'circle' NOT NULL,
	"assistant_color" text DEFAULT 'ink' NOT NULL,
	"assistant_expression" text DEFAULT 'neutral' NOT NULL,
	"assistant_provider" text,
	"assistant_model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_accounts_language_check" CHECK ("core_accounts"."language" IN ('en', 'mn')),
	CONSTRAINT "core_accounts_timezone_check" CHECK (char_length("core_accounts"."timezone") <= 64),
	CONSTRAINT "core_accounts_assistant_body_check" CHECK ("core_accounts"."assistant_body" IN ('circle', 'pebble', 'squircle', 'capsule', 'triangle', 'hexagon', 'cloud', 'drop')),
	CONSTRAINT "core_accounts_assistant_color_check" CHECK ("core_accounts"."assistant_color" IN ('ink', 'brown', 'red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink', 'grey')),
	CONSTRAINT "core_accounts_assistant_expression_check" CHECK ("core_accounts"."assistant_expression" IN ('neutral', 'attentive', 'surprised', 'excited', 'happy', 'laughing', 'angry', 'sad', 'scared', 'wary', 'confused', 'curious', 'proud', 'shy', 'bored', 'sleepy')),
	CONSTRAINT "core_accounts_assistant_provider_check" CHECK ("core_accounts"."assistant_provider" ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
	CONSTRAINT "core_accounts_assistant_model_check" CHECK (("core_accounts"."assistant_provider" is null) = ("core_accounts"."assistant_model" is null) and char_length("core_accounts"."assistant_model") <= 200)
);
--> statement-breakpoint
CREATE TABLE "core_account_codes" (
	"email" text PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"sent" integer DEFAULT 1 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core_account_identities" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"method" text NOT NULL,
	"subject" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core_account_logins" (
	"account_id" text PRIMARY KEY DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"email" text NOT NULL,
	"email_verified_at" timestamp with time zone,
	"password_hash" text,
	"factor" jsonb,
	"failed_checks" integer DEFAULT 0 NOT NULL,
	"blocked_until" timestamp with time zone,
	"session_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core_personal_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"sealed" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "core_personal_notes" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"content" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_personal_notes_kind_check" CHECK ("core_personal_notes"."kind" IN ('memory', 'skill'))
);
--> statement-breakpoint
CREATE TABLE "core_personal_threads" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"title" text NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "core_account_events" ADD CONSTRAINT "core_account_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_account_members" ADD CONSTRAINT "core_account_members_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."core_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_account_members" ADD CONSTRAINT "core_account_members_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_account_identities" ADD CONSTRAINT "core_account_identities_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_account_logins" ADD CONSTRAINT "core_account_logins_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_personal_connections" ADD CONSTRAINT "core_personal_connections_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_personal_notes" ADD CONSTRAINT "core_personal_notes_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_personal_threads" ADD CONSTRAINT "core_personal_threads_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "core_account_events_account_created_idx" ON "core_account_events" USING btree ("account_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_members_org_account_key" ON "core_account_members" USING btree ("org_id","account_id");--> statement-breakpoint
CREATE INDEX "core_account_members_account_idx" ON "core_account_members" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_identities_method_subject_key" ON "core_account_identities" USING btree ("method","subject");--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_identities_account_method_key" ON "core_account_identities" USING btree ("account_id","method");--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_logins_email_key" ON "core_account_logins" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "core_personal_connections_account_key_name" ON "core_personal_connections" USING btree ("account_id","key","name");--> statement-breakpoint
CREATE UNIQUE INDEX "core_personal_notes_account_kind_name" ON "core_personal_notes" USING btree ("account_id","kind","name");--> statement-breakpoint
CREATE INDEX "core_personal_threads_account_updated_idx" ON "core_personal_threads" USING btree ("account_id","updated_at");
--> statement-breakpoint
-- A membership goes with its member.
ALTER TABLE core_account_members ADD CONSTRAINT core_account_members_user_org_fkey
  FOREIGN KEY (org_id, user_id) REFERENCES core_users (org_id, id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE core_account_members ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_members FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_tenant ON core_account_members USING (core_tenant_visible(org_id)) WITH CHECK (core_tenant_visible(org_id));
--> statement-breakpoint
-- Personal rows: visible and writable only to a transaction working for that account
-- (withAccount sets app.account_id). erxes_core_system bypasses it, as for organisations.
CREATE OR REPLACE FUNCTION core_account_visible(p_account_id text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT p_account_id = current_setting('app.account_id', true)
$$;
--> statement-breakpoint
ALTER TABLE core_accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_accounts FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_accounts USING (core_account_visible(id)) WITH CHECK (core_account_visible(id));
--> statement-breakpoint
ALTER TABLE core_account_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_account_events USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
-- The account's log is append-only: entries go only with their account.
CREATE OR REPLACE FUNCTION core_account_events_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'core_account_events is append-only';
END $$;
--> statement-breakpoint
CREATE TRIGGER core_account_events_append_only BEFORE UPDATE ON core_account_events
  FOR EACH ROW EXECUTE FUNCTION core_account_events_append_only();
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_accounts, core_account_members, core_account_events TO erxes_core_system;
--> statement-breakpoint
ALTER TABLE core_account_logins ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_logins FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_account_logins USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_account_logins TO erxes_core_system;
--> statement-breakpoint
ALTER TABLE core_personal_connections ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_personal_connections FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_personal_connections USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_personal_connections TO erxes_core_system;
--> statement-breakpoint
ALTER TABLE core_personal_notes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_personal_notes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_personal_notes USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_personal_notes TO erxes_core_system;
--> statement-breakpoint
ALTER TABLE core_personal_threads ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_personal_threads FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_personal_threads USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_personal_threads TO erxes_core_system;
--> statement-breakpoint
ALTER TABLE core_account_identities ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_identities FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_account_identities USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_account_identities TO erxes_core_system;
--> statement-breakpoint
-- Codes exist before their account: with no policy, only system work reads them.
ALTER TABLE core_account_codes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_codes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_account_codes TO erxes_core_system;
