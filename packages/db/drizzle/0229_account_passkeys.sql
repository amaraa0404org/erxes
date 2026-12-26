CREATE TABLE "core_account_passkeys" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text DEFAULT nullif(current_setting('app.account_id', true), '') NOT NULL,
	"name" text NOT NULL,
	"credential_id" text NOT NULL,
	"public_key" text NOT NULL,
	"counter" bigint NOT NULL,
	"device_type" text NOT NULL,
	"backed_up" boolean NOT NULL,
	"transports" text,
	"aaguid" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "core_account_events" DROP CONSTRAINT "core_account_events_action_check";--> statement-breakpoint
ALTER TABLE "core_account_sessions" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "core_account_passkeys" ADD CONSTRAINT "core_account_passkeys_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "public"."core_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "core_account_passkeys_credential_key" ON "core_account_passkeys" USING btree ("credential_id");--> statement-breakpoint
CREATE INDEX "core_account_passkeys_account_idx" ON "core_account_passkeys" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "core_account_events" ADD CONSTRAINT "core_account_events_action_check" CHECK ("core_account_events"."action" IN ('account.created', 'account.updated', 'account.signed_in', 'account.sign_in_failed', 'account.password_changed', 'account.method_connected', 'account.method_removed', 'account.passkey_added', 'account.passkey_removed', 'account.two_factor_enabled', 'account.two_factor_disabled', 'account.sessions_ended'));
--> statement-breakpoint
ALTER TABLE core_account_passkeys ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE core_account_passkeys FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY core_account ON core_account_passkeys USING (core_account_visible(account_id)) WITH CHECK (core_account_visible(account_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON core_account_passkeys TO erxes_core_system;
