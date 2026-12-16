CREATE TABLE "core_account_events" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"action" text NOT NULL,
	"actor_org_id" text,
	"actor_user_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_account_events_action_check" CHECK ("core_account_events"."action" IN ('account.created', 'account.updated', 'account.shared', 'account.unshared', 'account.detached'))
);
--> statement-breakpoint
CREATE TABLE "core_account_members" (
	"org_id" text DEFAULT nullif(current_setting('app.org_id', true), '') NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"kind" text NOT NULL,
	"session_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "core_account_members_pkey" PRIMARY KEY("org_id","user_id","kind"),
	CONSTRAINT "core_account_members_kind_check" CHECK ("core_account_members"."kind" IN ('own', 'joined'))
);
--> statement-breakpoint
CREATE TABLE "core_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"full_name" text,
	"first_name" text,
	"last_name" text,
	"timezone" text,
	"language" text,
	"appearance" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notify_by_email" boolean DEFAULT true NOT NULL,
	"notify_in_browser" boolean DEFAULT true NOT NULL,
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
ALTER TABLE "core_account_events" ADD CONSTRAINT "core_account_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_account_members" ADD CONSTRAINT "core_account_members_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."core_organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_account_members" ADD CONSTRAINT "core_account_members_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "core_account_events_account_created_idx" ON "core_account_events" USING btree ("account_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_members_org_account_key" ON "core_account_members" USING btree ("org_id","account_id");--> statement-breakpoint
CREATE INDEX "core_account_members_account_idx" ON "core_account_members" USING btree ("account_id");--> statement-breakpoint
-- A member's bindings go with the member.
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