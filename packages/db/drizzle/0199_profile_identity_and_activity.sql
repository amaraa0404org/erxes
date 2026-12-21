ALTER TABLE "core_account_events" DROP CONSTRAINT "core_account_events_action_check";--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "avatar_url" text;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "avatar_key" text;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "avatar_content_type" text;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "links" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "notification_groups" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "core_account_events" ADD CONSTRAINT "core_account_events_action_check" CHECK ("core_account_events"."action" IN ('account.created', 'account.updated', 'account.shared', 'account.unshared', 'account.detached', 'account.signed_in', 'account.sign_in_failed', 'account.password_changed', 'account.two_factor_enabled', 'account.two_factor_disabled', 'account.sessions_ended'));