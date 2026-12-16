ALTER TABLE "core_account_logins" ADD COLUMN "factor" jsonb;--> statement-breakpoint
ALTER TABLE "core_account_logins" ADD COLUMN "failed_checks" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "core_account_logins" ADD COLUMN "blocked_until" timestamp with time zone;