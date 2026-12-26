ALTER TABLE "core_account_sessions" ADD COLUMN "app" text;--> statement-breakpoint
ALTER TABLE "core_account_sessions" ADD COLUMN "parent_id" text;--> statement-breakpoint
CREATE INDEX "core_account_sessions_parent_idx" ON "core_account_sessions" USING btree ("parent_id");