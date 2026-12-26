ALTER TABLE "core_users" DROP CONSTRAINT "core_users_sign_in_check";--> statement-breakpoint
ALTER TABLE "core_users" ADD COLUMN "invited_account_id" text;--> statement-breakpoint
ALTER TABLE "core_accounts" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "core_users" ADD CONSTRAINT "core_users_invited_account_id_fkey" FOREIGN KEY ("invited_account_id") REFERENCES "public"."core_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "core_users_invited_account_key" ON "core_users" USING btree ("invited_account_id","org_id") WHERE "core_users"."invited_account_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "core_accounts_username_key" ON "core_accounts" USING btree ("username" text_pattern_ops);--> statement-breakpoint
ALTER TABLE "core_users" ADD CONSTRAINT "core_users_sign_in_check" CHECK (not "core_users"."can_sign_in" and "core_users"."status" <> 'invited' or "core_users"."can_sign_in" and ("core_users"."email" is not null or "core_users"."status" <> 'active'));--> statement-breakpoint
ALTER TABLE "core_accounts" ADD CONSTRAINT "core_accounts_username_check" CHECK ("core_accounts"."username" ~ '^[a-z0-9_]+([.][a-z0-9_]+)*$' and char_length("core_accounts"."username") between 3 and 30);