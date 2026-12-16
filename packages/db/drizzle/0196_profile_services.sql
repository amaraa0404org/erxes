CREATE TABLE "core_account_logins" (
	"account_id" text PRIMARY KEY DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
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
ALTER TABLE "core_account_logins" ADD CONSTRAINT "core_account_logins_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_personal_connections" ADD CONSTRAINT "core_personal_connections_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_personal_notes" ADD CONSTRAINT "core_personal_notes_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core_personal_threads" ADD CONSTRAINT "core_personal_threads_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_logins_email_key" ON "core_account_logins" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "core_personal_connections_account_key_name" ON "core_personal_connections" USING btree ("account_id","key","name");--> statement-breakpoint
CREATE UNIQUE INDEX "core_personal_notes_account_kind_name" ON "core_personal_notes" USING btree ("account_id","kind","name");--> statement-breakpoint
CREATE INDEX "core_personal_threads_account_updated_idx" ON "core_personal_threads" USING btree ("account_id","updated_at");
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
