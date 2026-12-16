ALTER TABLE "core_account_logins" ADD COLUMN "grants" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "core_account_logins" ADD COLUMN "reset_hash" text;--> statement-breakpoint
ALTER TABLE "core_account_logins" ADD COLUMN "reset_expires" timestamp with time zone;